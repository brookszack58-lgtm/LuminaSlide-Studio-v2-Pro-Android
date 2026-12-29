// Empty browser shim for Node built-in modules referenced inside browser-compatible
// dependencies (e.g., pptxgenjs's Node-guarded require('fs') / require('https')).
const emptyShim: Record<string, never> = {};

export default emptyShim;
