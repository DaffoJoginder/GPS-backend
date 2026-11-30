// Public API of the field module (driver/attendant app): other modules import only from here.
export { createFieldRouter } from "./route/index.js";
export type {
  CrewRole,
  FieldToday,
  FieldTripDetail,
  FieldTripView,
} from "./field.model.js";
