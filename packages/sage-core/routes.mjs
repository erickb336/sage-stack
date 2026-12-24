export const SIZES = {
  tiny: ["build"],
  small: ["build", "code-review", "qa"],
  fix: ["build", "code-review"],
  large: ["design", "pe", "build", "code-review", "security-review", "ux-review", "qa"],
  investigate: ["investigate", "evidence-review"],
};
export const BUILD_SIZES = Object.keys(SIZES).filter((size) => SIZES[size].includes("build"));
export const BUILD_SIZE_LIST = `${BUILD_SIZES.slice(0, -1).join(", ")} or ${BUILD_SIZES.at(-1)}`;
export const NEXT = {
  framed: ["designing", "briefed"],
  designing: ["awaiting-you"],
  "awaiting-you": ["briefed", "designing"],
  briefed: ["building"],
  building: ["held", "reviewing"],
  held: ["building", "briefed"],
  reviewing: ["verifying"],
  repairing: ["reviewing"],
  replan: ["briefed"],
  verifying: ["verified", "concluded", "reviewing"],
  verified: ["merged", "pr-ready", "reviewing"],
  "pr-ready": ["merged", "reviewing"],
  merged: [],
  concluded: [],
  abandoned: [],
};
export const STOP_STATES = ["held", "replan", "merged", "concluded", "abandoned"];
