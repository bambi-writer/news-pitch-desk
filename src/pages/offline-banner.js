import { replace } from "../components/dom.js";
import { banner } from "../components/states.js";

// Shows "You're offline" at the top of main while the browser is offline. Data already on screen stays (in memory only).
export function watchOffline(slot, win = window) {
  const draw = () => {
    if (win.navigator.onLine === false) { replace(slot, banner("offline", "You're offline. Showing what was loaded before.")); slot.setAttribute("role", "status"); }
    else { replace(slot); slot.removeAttribute("role"); }
  };
  win.addEventListener("online", draw); win.addEventListener("offline", draw);
  draw();
  return () => { win.removeEventListener("online", draw); win.removeEventListener("offline", draw); };
}
