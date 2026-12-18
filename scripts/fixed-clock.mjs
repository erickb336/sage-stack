export function fixClock(at) {
  const Real = globalThis.Date;
  globalThis.Date = class extends Real {
    constructor(...args) { super(...(args.length ? args : [at])); }
  };
  return () => { globalThis.Date = Real; };
}

if (process.env.SAGE_TEST_CLOCK) fixClock(process.env.SAGE_TEST_CLOCK);
