import { notFound } from "next/navigation";

/** Any deeper unknown address (/ru/a/b): show the branded 404. */
export default function UnknownPage() {
  notFound();
}
