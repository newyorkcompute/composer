import { afterAll } from "vitest";

// Test files that share a worker share its window too, so clear what a file
// leaves there before the next one starts.
afterAll(() => {
  Reflect.deleteProperty(window, "composer");
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
});
