// The entry an edition and the integrations use: the start over the ports, with the user's state
// it composes, one activation of the domain with the runtime global that plugins register
// through, the contract version it is built with, the port set with its version and the port kit.
export { type Activation, type ActivationOptions, activate, CONTRACT_VERSION } from "./activation";
export type { DocumentSource } from "./public-api/reads";
export type { Host, RegistrationRecord, RegistrationState, Refusal } from "./public-api/runtime";
export { type KitOptions, type KitResult, kitPassed, runPortKit } from "./port-kit";
export {
  incomplete,
  type PortBindings,
  type PortName,
  PORTS,
  PORTS_VERSION,
  unavailable,
} from "./port-set";
export {
  type CoreBindings,
  type CoreDiagnostics,
  type CoreFeatures,
  type CoreNotice,
  type CoreStart,
  type LifecyclePort,
  type MountArea,
  type MountFailures,
  type Screens,
  type StartOptions,
  startCore,
} from "./start";
