import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mt-2 text-4xl">This page isn’t in the cookbook</h1>
      <p className="mt-3 text-ink-soft">The link may be old or mistyped.</p>
      <Link to="/" className="btn-primary mt-8">
        Go home
      </Link>
    </div>
  );
}
