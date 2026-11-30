// Public API of the parent module (parent portal): other modules import only from here.
export { createParentRouter } from "./route/index.js";
export type {
  ChildDetail,
  ChildLive,
  ChildTripSummary,
  ChildView,
} from "./parent.model.js";
