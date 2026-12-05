import { formatTitle } from "./format";

export function Button(props: { title: string }) {
  return <button className="btn-primary px-4">{formatTitle(props.title)}</button>;
}
