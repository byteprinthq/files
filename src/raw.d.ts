declare module '*.php?raw' {
    const text: string;
    export default text;
}
declare module '*?worker&inline' {
    const Made: new () => Worker;
    export default Made;
}
