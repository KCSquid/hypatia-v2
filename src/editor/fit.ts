/** Tells the styles how wide the math in a line is for its text size, so that a
 *  line that is too long for the page gets smaller until it fits. */
export function measure(...hosts: HTMLElement[]) {
  const widths = hosts.map((host) => {
    const el = host.firstElementChild;
    const math = (el?.shadowRoot ?? el)?.querySelector(".ML__latex");
    return el && math ? math.getBoundingClientRect().width / parseFloat(getComputedStyle(el).fontSize) : 0;
  });
  // All are read before any is written, or the page is laid out for each.
  hosts.forEach((host, i) => widths[i] > 0 && host.style.setProperty("--ems", (widths[i] + 0.6).toFixed(2)));
}

/** For when they may all have changed: a font has arrived, or paper has no
 *  scrolling for a line that turns out to be too long. */
export const measureAll = () => measure(...document.querySelectorAll<HTMLElement>(".line-field"));
