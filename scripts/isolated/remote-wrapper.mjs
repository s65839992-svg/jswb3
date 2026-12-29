// Disabled after the shared Free quota incident. A request number is not
// a single-use reservation. Do not issue reusable write-capable Workers.
export function renderDrill(){
  throw Error("Remote D1 write drills paused. No automatic restart at UTC midnight.");
}
