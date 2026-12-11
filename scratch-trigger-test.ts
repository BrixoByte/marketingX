// temporary trigger test — type errors for the error-spike detector
const x: number = "this is not a number";
const y: string = 42;
const z: boolean = 123;
const w: number[] = "definitely not an array";
console.log(x, y, z, w);
