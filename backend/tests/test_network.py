import asyncio
import errno
import io
import socket
import ssl
import threading
import unittest
from unittest import mock

from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.network import (
    HOSTS,
    LARGEST,
    Network,
    allowed,
    failure_reason,
    tls_context,
)

STORE = "https://store.steampowered.com/api/appdetails?appids=10"
TOKEN = f"{STORE}&access_token=secret123"


def setUpModule():
    guard = mock.patch.object(
        socket.socket, "connect", side_effect=ConnectionRefusedError("no network in tests")
    )
    guard.start()
    unittest.addModuleCleanup(guard.stop)


def answer(status: str, headers: dict[str, str], body: bytes = b"") -> bytes:
    lines = "".join(f"{name}: {value}\r\n" for name, value in headers.items())
    return f"HTTP/1.1 {status}\r\n{lines}\r\n".encode() + body


OK = answer(
    "200 OK",
    {
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": "browserid=1; path=/",
        "X-Served-By": "cache",
        "Content-Length": "8",
    },
    b'{"ok":1}',
)


class Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


class Wire:
    """A connection that answers from bytes, `step` at a time, and keeps what it was sent."""

    def __init__(self, data: bytes = OK, step: int = 4096, clock: Clock | None = None) -> None:
        self.data = io.BytesIO(data)
        self.step = step
        self.clock = clock
        self.sent = bytearray()
        self.timeouts: list[float] = []
        self.reads = 0
        self.closed = False

    def settimeout(self, timeout: float) -> None:
        self.timeouts.append(timeout)

    def sendall(self, data: bytes) -> None:
        self.sent += data

    def recv_into(self, buffer) -> int:
        self.reads += 1
        if self.clock:
            self.clock.now += 1
        chunk = self.data.read(min(self.step, len(buffer)))
        buffer[: len(chunk)] = chunk
        return len(chunk)

    def close(self) -> None:
        self.closed = True


class Connector:
    """Opens the wire it was given, or fails as told; keeps each host and time-out asked."""

    def __init__(self, outcome: Wire | BaseException | None = None) -> None:
        self.outcome = outcome or Wire()
        self.opened: list[tuple[str, float]] = []

    def __call__(self, host: str, timeout: float) -> Wire:
        self.opened.append((host, timeout))
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome


def ask(outcome=None, address=STORE, **options):
    connector = Connector(outcome)
    return Network(connector).request(address, **options), connector


class AnswerTest(unittest.TestCase):
    def test_answers_the_status_the_content_type_and_the_body(self):
        wire = Wire()
        result, connector = ask(wire, timeout_ms=5000)
        self.assertEqual(
            result,
            {
                "status": 200,
                "headers": {"Content-Type": "application/json; charset=utf-8"},
                "body": '{"ok":1}',
            },
        )
        self.assertEqual(connector.opened, [("store.steampowered.com", 5.0)])
        self.assertTrue(wire.closed)

    def test_answers_an_error_status_and_a_chunked_body(self):
        result, _ = ask(Wire(answer("404 Not Found", {"Content-Length": "2"}, b"no")))
        self.assertEqual(result, {"status": 404, "headers": {}, "body": "no"})
        chunked = answer(
            "200 OK", {"Transfer-Encoding": "chunked"}, b'4\r\n{"a"\r\n3\r\n:1}\r\n0\r\n\r\n'
        )
        self.assertEqual(ask(Wire(chunked))[0]["body"], '{"a":1}')

    def test_answers_a_redirect_without_following_it(self):
        moved = answer(
            "302 Found", {"Location": "http://127.0.0.1:8080/json", "Content-Length": "0"}
        )
        result, connector = ask(Wire(moved))
        self.assertEqual(result, {"status": 302, "headers": {}, "body": ""})
        self.assertEqual([host for host, _ in connector.opened], ["store.steampowered.com"])


class RefusalTest(unittest.TestCase):
    def assertRefused(self, **request):
        request.setdefault("address", STORE)
        result, connector = ask(**request)
        self.assertEqual(result["failure"], "refused")
        self.assertEqual(connector.opened, [])

    def test_refuses_addresses_off_the_list(self):
        for address in (
            "https://example.com/",
            "http://store.steampowered.com/",
            "https://store.steampowered.com.example.com/",
            "https://store.steampowered.com:8443/",
            "https://store.steampowered.com:443/",
            "https://user@store.steampowered.com/",
            "https://store.steampowered.com\t/",
            "https://store.\tsteampowered.com/",
            "https://store.steampowered.com/a b",
            "https://store.steampowered.com/\r\nHost: other.example",
            "https://store.steampowered.com/café",
            "not an address",
            None,
            10,
        ):
            with self.subTest(address=address):
                self.assertRefused(address=address)

    def test_refuses_time_outs_the_features_never_ask(self):
        for timeout_ms in (0, 0.5, -1, 10_001, float("nan"), float("inf"), "5000", True, None):
            with self.subTest(timeout_ms=timeout_ms):
                self.assertRefused(timeout_ms=timeout_ms)

    def test_sends_a_time_out_from_1_to_10000_ms_and_10000_without_one(self):
        timeouts = [ask(Wire(), timeout_ms=ms)[1].opened[0][1] for ms in (1, 10_000)]
        self.assertEqual(timeouts + [ask(Wire())[1].opened[0][1]], [0.001, 10.0, 10.0])

    def test_refuses_any_method_but_get(self):
        for method in ("POST", "HEAD", "PROPFIND", "get", None):
            with self.subTest(method=method):
                self.assertRefused(method=method)

    def test_refuses_headers_from_the_caller(self):
        for header in (
            {"Host": "other.example"},
            {"Content-Length": "0"},
            {"Transfer-Encoding": "chunked"},
            {"Cookie": "steamLoginSecure=1"},
            {"Accept": "text/html\r\nX-Injected: 1"},
            {"Accept": "application/json"},
        ):
            with self.subTest(header=header):
                self.assertRefused(headers=header)

    def test_refuses_a_body(self):
        for body in ("x", "GET /json HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", b"x"):
            with self.subTest(body=body):
                self.assertRefused(body=body)

    def test_sends_the_request_line_and_three_headers_alone(self):
        wire = Wire()
        result, _ = ask(wire, method="GET", headers={}, body="")
        self.assertEqual(result["status"], 200)
        self.assertEqual(
            bytes(wire.sent),
            b"GET /api/appdetails?appids=10 HTTP/1.1\r\nHost: store.steampowered.com\r\n"
            b"Accept-Encoding: identity\r\nConnection: close\r\n\r\n",
        )


class LimitTest(unittest.TestCase):
    def test_ends_timed_out_when_the_answer_drips_past_its_time_out(self):
        clock = Clock()
        wire = Wire(step=1, clock=clock)
        result = Network(Connector(wire), clock).request(STORE, timeout_ms=5000)
        self.assertEqual(result["failure"], "timed-out")
        self.assertEqual(wire.reads, 5)
        self.assertEqual(wire.timeouts, [5, 5, 4, 3, 2, 1])
        self.assertTrue(wire.closed)

    def test_fails_an_answer_over_one_mebibyte_reading_no_further(self):
        large = answer("200 OK", {"Content-Length": str(5 * LARGEST)}, bytes(5 * LARGEST))
        size = f"{LARGEST + 10:x}".encode()
        chunked = answer(
            "200 OK", {"Transfer-Encoding": "chunked"}, size + b"\r\n" + bytes(LARGEST + 10)
        )
        for data in (large, chunked):
            wire = Wire(data, step=64 * 1024)
            result, _ = ask(wire)
            self.assertEqual(result, {"failure": "failed", "message": "AnswerTooLarge"})
            self.assertLess(wire.data.tell(), LARGEST + 128 * 1024)

    def test_answers_one_mebibyte(self):
        whole = answer("200 OK", {"Content-Length": str(LARGEST)}, b"a" * LARGEST)
        self.assertEqual(len(ask(Wire(whole, step=64 * 1024))[0]["body"]), LARGEST)


class FailureTest(unittest.TestCase):
    def test_tells_each_failure_apart_and_names_only_its_kind(self):
        cases = [
            (socket.gaierror(8, TOKEN), "offline"),
            (ConnectionRefusedError(TOKEN), "offline"),
            (ConnectionResetError(TOKEN), "offline"),
            (OSError(errno.ENETUNREACH, TOKEN), "offline"),
            (TimeoutError(TOKEN), "timed-out"),
            (ssl.SSLCertVerificationError(TOKEN), "failed"),
            (Wire(b"HTTP/1.1 abc " + TOKEN.encode() + b"\r\n\r\n"), "failed"),
            (Wire(answer("200 OK", {"Content-Length": "10"}, b"abc")), "failed"),
            (Wire(answer("200 OK", {"Transfer-Encoding": "chunked"}, b"zz\r\n")), "failed"),
        ]
        for outcome, reason in cases:
            with self.subTest(outcome=outcome):
                result, _ = ask(outcome)
                self.assertEqual(result["failure"], reason)
                self.assertNotIn("steampowered", result["message"])
                self.assertNotIn("secret123", result["message"])
                self.assertRegex(result["message"], r"^[A-Za-z]+$")

    def test_the_default_connection_asks_only_the_store_on_443(self):
        with mock.patch("socket.create_connection", side_effect=ConnectionRefusedError) as opened:
            self.assertEqual(Network().request(STORE, timeout_ms=5000)["failure"], "offline")
        opened.assert_called_once_with(("store.steampowered.com", 443), 5.0)

    def test_verifies_tls(self):
        context = tls_context()
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(context.check_hostname)

    def test_lists_only_the_store(self):
        self.assertEqual(HOSTS, ("store.steampowered.com",))
        self.assertTrue(allowed(STORE))


class Settings:
    def read(self) -> dict:
        return {"state": {}}


class Held(Wire):
    """A wire that waits for `go` before its first answer, counting the ones waiting."""

    def __init__(self, go: threading.Event, waiting: list) -> None:
        super().__init__()
        self.go = go
        self.waiting = waiting

    def recv_into(self, buffer) -> int:
        if self.reads == 0:
            self.waiting.append(threading.current_thread().name)
            self.go.wait(5)
        return super().recv_into(buffer)


class MethodTest(unittest.TestCase):
    def test_tells_an_editions_own_error_as_a_request_does(self):
        self.assertEqual(failure_reason(TimeoutError()), "timed-out")
        self.assertEqual(failure_reason(socket.gaierror()), "offline")
        self.assertEqual(failure_reason(ConnectionRefusedError()), "offline")
        self.assertEqual(failure_reason(OSError(errno.ENETUNREACH, "down")), "offline")
        self.assertEqual(failure_reason(ValueError("no")), "failed")

    def test_answers_offline_without_a_network(self):
        methods = SettingsMethods(store=None)  # type: ignore[arg-type]
        self.assertEqual(asyncio.run(methods.request(STORE))["failure"], "offline")

    def test_passes_the_named_arguments_as_given(self):
        connector = Connector()
        methods = SettingsMethods(store=None, network=Network(connector))  # type: ignore[arg-type]
        self.assertEqual(
            asyncio.run(methods.request(address=STORE, timeout_ms=2500))["status"], 200
        )
        self.assertEqual(connector.opened, [("store.steampowered.com", 2.5)])
        for options in ({"method": "POST"}, {"timeout_ms": "2500"}, {"headers": {"Host": "x"}}):
            with self.subTest(options=options):
                answer = asyncio.run(methods.request(address=STORE, **options))
                self.assertEqual(answer["failure"], "refused")
        self.assertEqual(len(connector.opened), 1)

    def test_requests_held_on_the_network_leave_the_settings_free(self):
        go, waiting = threading.Event(), []
        wires = iter([Held(go, waiting) for _ in range(40)])
        network = Network(lambda host, timeout: next(wires))
        methods = SettingsMethods(Settings(), network=network)  # type: ignore[arg-type]

        async def meanwhile():
            asked = [asyncio.ensure_future(methods.request(STORE)) for _ in range(40)]
            try:
                settings = await asyncio.wait_for(methods.get_settings(), 2)
                await asyncio.sleep(0.2)
                running = len(waiting)
            finally:
                go.set()
            return settings, running, await asyncio.gather(*asked)

        settings, running, answers = asyncio.run(meanwhile())
        self.assertEqual(settings, {"state": {}})
        self.assertEqual(running, 8)
        self.assertEqual([a["status"] for a in answers], [200] * 40)
        self.assertTrue(all(name.startswith("request") for name in waiting))


if __name__ == "__main__":
    unittest.main()
