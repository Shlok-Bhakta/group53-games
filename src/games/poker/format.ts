export const chips = (n: number) => n.toLocaleString("en-US");
export const chipCount = (n: number) => `${chips(n)} ${n === 1 ? "chip" : "chips"}`;
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
