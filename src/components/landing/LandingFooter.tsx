import Link from "next/link";

export default function LandingFooter() {
  return (
    <footer className="bg-surface border-t border-default pt-14 pb-8 transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-8 sm:gap-10 mb-12">
          <div className="sm:col-span-2">
            <div className="flex items-center gap-2.5 mb-4">
              <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center">
                <i className="las la-chart-line text-white text-xl" />
              </div>
              <span className="text-xl font-bold text-primary">ProfitPulse</span>
            </div>
            <p className="text-secondary text-sm max-w-sm leading-relaxed">
              A dedicated trading journal and analytics workspace built to help Global and Indian Domestic traders measure edge, control drawdown, and review execution with clarity.
            </p>
          </div>

          <div>
            <h4 className="text-primary font-bold text-sm mb-4">Platform</h4>
            <ul className="space-y-2.5 text-sm text-secondary">
              <li>
                <Link href="#analytics" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  Interactive Preview
                </Link>
              </li>
              <li>
                <Link href="#markets" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  Markets &amp; Sync
                </Link>
              </li>
              <li>
                <Link href="#features" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  Features
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  Pricing
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-primary font-bold text-sm mb-4">Get Started</h4>
            <ul className="space-y-2.5 text-sm text-secondary">
              <li>
                <Link href="/register" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  Create Free Workspace
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  Sign In
                </Link>
              </li>
              <li>
                <Link href="#workflow" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  How It Works
                </Link>
              </li>
              <li>
                <Link href="#faq" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                  FAQ
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-subtle pt-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-muted text-xs">
            © {new Date().getFullYear()} ProfitPulse. All rights reserved.
          </p>
          <p className="text-muted text-xs">
            Designed for Global (USD) &amp; Indian Domestic (INR) trading journals
          </p>
        </div>
      </div>
    </footer>
  );
}
