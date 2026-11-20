import Link from "next/link";
export default function NotFound() {
  return (
    <div className="mx-auto max-w-md text-center">
      <h1 className="font-display text-2xl">Not found</h1>
      <Link href="/" className="mt-3 inline-block text-lavender">Back to overview</Link>
    </div>
  );
}
