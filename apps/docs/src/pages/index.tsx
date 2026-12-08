import type { ReactNode } from "react";
import clsx from "clsx";
import Link from "@docusaurus/Link";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import Layout from "@theme/Layout";
import Heading from "@theme/Heading";
import styles from "./index.module.css";

interface QuickCardItem {
  title: string;
  description: string;
  to: string;
  cta: string;
}

const QUICK_CARDS: readonly QuickCardItem[] = [
  {
    title: "Platform Guide",
    description:
      "Multi-company 5-layer Postgres RLS vault, metadata-driven models, O2M/M2M relations, form layouts, workflows, and dashboards.",
    to: "/docs/platform/multi-company-security",
    cta: "Explore Platform",
  },
  {
    title: "Scripting v2 Handbook",
    description:
      "QuickJS WASM sandbox, same-app lib:<name> bundling, exact BigInt Decimal, UTC date.*, dynamic UI overrides, and allowlisted http.fetch.",
    to: "/docs/scripting/overview",
    cta: "Read Scripting v2",
  },
  {
    title: "Build a .smapp App",
    description:
      "Author canonical formatVersion 1 .smapp packages, validate locally with pnpm smapp:validate, and sign or lock apps with Ed25519.",
    to: "/docs/smapp/anatomy",
    cta: "Start Packaging",
  },
  {
    title: "NovaTech Showcase",
    description:
      "Walk through a complete 4-app Electronics Store ERP (Catalog, Inventory, Sales & POS, Warranty & Repairs) with 5 RBAC roles.",
    to: "/docs/smapp/electronics-showcase",
    cta: "View Showcase",
  },
];

function HomepageHeader(): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  return (
    <header className={styles.heroBanner}>
      <div className="container">
        <span className="badge-v15">v1.5.0 · Open-Source Blank-Canvas ERP</span>
        <Heading as="h1" className={styles.heroTitle}>
          {siteConfig.title}
        </Heading>
        <p className={styles.heroSubtitle}>{siteConfig.tagline}</p>
        <div className={styles.buttons}>
          <Link className={clsx("button button--lg", styles.primaryBtn)} to="/docs/intro">
            Get Started
          </Link>
          <Link
            className={clsx("button button--lg button--outline", styles.secondaryBtn)}
            to="/docs/scripting/overview"
          >
            Scripting v2 Reference
          </Link>
        </div>
      </div>
    </header>
  );
}

function QuickCards(): ReactNode {
  return (
    <section className={styles.cardsSection}>
      <div className="container">
        <div className={styles.cardsGrid}>
          {QUICK_CARDS.map((card) => (
            <Link key={card.title} to={card.to} className={styles.card}>
              <div>
                <Heading as="h2" className={styles.cardTitle}>
                  {card.title}
                </Heading>
                <p className={styles.cardDesc}>{card.description}</p>
              </div>
              <span className={styles.cardLink}>{card.cta} →</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Home(): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  return (
    <Layout title={siteConfig.title} description={siteConfig.tagline}>
      <HomepageHeader />
      <main>
        <QuickCards />
      </main>
    </Layout>
  );
}
