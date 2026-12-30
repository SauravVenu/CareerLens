import type { ReactNode } from "react";
import Link from "next/link";

interface AuthLayoutProps {
  children: ReactNode;
  activePage: "signup" | "login" | "verify" | "forgot" | "reset";
}

export default function AuthLayout({ children, activePage }: AuthLayoutProps) {
  return (
    <div className="auth-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="site-header">
        <div className="container nav-inner">
          <Link href="/" className="brand">
            Career<span>Lens</span>
          </Link>
          <nav className="nav-links" aria-label="Authentication navigation">
            <Link href="/" className="nav-link hide-sm">
              &larr; Back to home
            </Link>
            {(activePage === "signup" || activePage === "forgot" || activePage === "reset") && (
              <Link href="/login" className="btn btn-white auth-nav-btn">
                Log in
              </Link>
            )}
            {activePage === "login" && (
              <Link href="/signup" className="btn btn-white auth-nav-btn">
                Sign up
              </Link>
            )}
            {activePage === "verify" && (
              <Link href="/" className="btn btn-white auth-nav-btn">
                Home
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" className="auth-main">
        <div className="container auth-container">{children}</div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            <strong>CareerLens</strong> &middot; Built by two college students for students.
          </span>
          <span>Suggestions are guidance, not final decisions.</span>
        </div>
      </footer>
    </div>
  );
}
