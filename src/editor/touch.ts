/** Whether fingers are the main way of pointing here, so there is probably no
 *  keyboard. */
export const onTouch = (): boolean => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
