// The entry an edition starts the core from: the start over the ports and one activation of the
// domain, with the runtime global plugins register through; the ports version and the kit; the
// copies' registry the Coexistence port binds; the Art cache's platform as a page has it; and the
// rule by which a place's own gestures stand for the bindings' controller defaults.
export { type Activation, activate } from "./activation";
export {
  type BindingAction,
  buttonBindings,
  DEFAULT_BUTTONS,
  keepsDefaultButton,
} from "./bindings/bindings";
export { sharedCoexistence } from "./coexistence/shared";
export { kitPassed, runPortKit } from "./port-kit";
export { PORTS_VERSION, unavailable } from "./port-set";
export { NETWORK_HOSTS } from "./ports";
export { artPlatform } from "./shelves/art-platform";
export type { Host } from "./public-api/runtime";
export { type CoreBindings, type CoreStart, type LifecyclePort, startCore } from "./start";
