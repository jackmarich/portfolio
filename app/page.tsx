'use client';

import dynamic from 'next/dynamic';

const Scene = dynamic(() => import('@/components/Scene'), { ssr: false });

const projects = [
  {
    name: 'Draw the Flag',
    href: 'https://drawtheflag.com',
    blurb: 'A flag-drawing game. 115,000+ players, $0 on marketing.',
  },
  {
    name: 'Living Earth',
    href: 'https://earth.jackmarich.com',
    blurb: 'Live globe of planes and ships. 13M updates a day.',
  },
  {
    name: "Bean's Bagels",
    href: 'https://eatbeansbagels.com',
    blurb: 'Campus bagel delivery. Served 37% of Lafayette.',
  },
  {
    name: 'Enough Safety',
    blurb: 'Go-to-market lead in London. 5M+ views, 500+ preorders.',
  },
];

const links = [
  { label: 'Email', href: 'mailto:jackmarich1@gmail.com' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/jackmarich' },
  { label: 'GitHub', href: 'https://github.com/jackmarich' },
  { label: 'Resume', href: '/jack-marich-resume.pdf' },
];

const linkClass =
  'font-medium underline decoration-[var(--muted)] underline-offset-[3px] hover:decoration-[var(--ink)]';

export default function Home() {
  return (
    <main className="home mx-auto grid min-h-[100svh] max-w-[1100px] grid-rows-[minmax(300px,1fr)_auto] md:h-[100svh] gap-4 px-6 py-5 md:gap-6 md:py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:grid-rows-1 md:items-center md:gap-12">
      <section className="order-2 md:order-1">
        <h1 className="text-[1.75rem] md:text-[2rem] font-semibold leading-tight tracking-[-0.02em]">Jack Marich</h1>
        <p className="mt-1 mb-5 text-[var(--muted)] md:mb-10">
          Engineer and founder. Computer Science at Lafayette College.
        </p>

        <ul className="mb-5 grid gap-3 md:mb-10 md:gap-4">
          {projects.map((p) => (
            <li key={p.name}>
              {p.href ? (
                <a href={p.href} target="_blank" rel="noopener" className={linkClass}>
                  {p.name}
                </a>
              ) : (
                <span className="font-medium">{p.name}</span>
              )}
              <span className="block text-[var(--muted)]">{p.blurb}</span>
            </li>
          ))}
        </ul>

        <p className="flex flex-wrap gap-x-6 gap-y-2">
          {links.map((l) => (
            <a key={l.label} href={l.href} target="_blank" rel="noopener" className={linkClass}>
              {l.label}
            </a>
          ))}
        </p>
      </section>

      <section className="order-1 h-full min-h-0 md:order-2 md:h-[min(620px,90svh)]">
        <Scene />
      </section>
    </main>
  );
}
