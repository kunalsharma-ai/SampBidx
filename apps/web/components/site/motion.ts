/** True when this visitor or the Console asked for no movement. */
export const still = () => typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.querySelector(".site")?.getAttribute("data-motion") === "off";
