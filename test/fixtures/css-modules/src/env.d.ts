declare module "*.module.css" {
  const classes: { readonly [key: string]: string };
  export default classes;
}
declare namespace JSX {
  interface IntrinsicElements {
    [tag: string]: Record<string, unknown>;
  }
  interface Element {}
}
declare module "*.module.scss" {
  const classes: { readonly [key: string]: string };
  export default classes;
}
