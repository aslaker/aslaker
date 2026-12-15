import { useState } from 'react'
import { FontProvider } from '../../context/FontContext'
import { ThemeProvider } from '../../context/ThemeContext'
import { calendarConfig, consultingCta, socialLinks, topicOptions } from '../../data/site-data'
import { pageNavigation, type ContentPage } from '../../data/pages'
import { submitToHubSpot } from '../../lib/hubspot'
import { AppShell } from '../shell'
import { ContactModal } from '../sections/contact'

/** A plain text page (about, consulting) inside the site's header, with the booking flow. */
export function ContentPageView({ page }: { page: ContentPage }) {
  const [booking, setBooking] = useState(false)
  const book = () => setBooking(true)

  return (
    <ThemeProvider>
      <FontProvider>
        <AppShell navigationItems={pageNavigation(page.path)} socialLinks={socialLinks} onBookCall={book}>
          <article className="mx-auto max-w-3xl px-4 pb-24 pt-32 sm:px-6">
            <h1 className="mb-6 font-heading text-3xl font-bold tracking-tight text-zinc-100 sm:text-4xl">{page.heading}</h1>
            {page.intro.map((text) => (
              <p key={text} className="mb-4 text-lg leading-relaxed text-zinc-300">{text}</p>
            ))}

            {page.sections.map((section) => (
              <section key={section.id} id={section.id} className="mt-12">
                <h2 className="mb-4 font-heading text-2xl font-medium text-zinc-100">
                  <span aria-hidden="true" style={{ color: 'var(--theme-primary-dark)' }}># </span>
                  {section.heading}
                </h2>
                {section.paragraphs?.map((text) => (
                  <p key={text} className="mb-4 leading-relaxed text-zinc-300">{text}</p>
                ))}
                {section.bullets && (
                  <ul className="mb-4 list-disc space-y-2 pl-5 leading-relaxed text-zinc-300">
                    {section.bullets.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                )}
                {section.links && (
                  <ul className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-sm">
                    {section.links.map((link) => (
                      <li key={link.href}>
                        <a href={link.href} className="underline underline-offset-4 hover:text-zinc-100" style={{ color: 'var(--theme-primary)' }}>
                          {link.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}

            <div className="mt-16">
              <button
                type="button"
                onClick={book}
                className="btn-press rounded bg-[var(--theme-primary-dark)] px-8 py-4 font-mono text-sm font-medium uppercase tracking-widest text-zinc-900 hover:bg-[var(--theme-primary)]"
              >
                {consultingCta.text}
              </button>
              <p className="mt-3 font-mono text-xs text-zinc-400">{consultingCta.subtext}</p>
            </div>
          </article>
        </AppShell>
        <ContactModal isOpen={booking} topicOptions={topicOptions} calendarConfig={calendarConfig} onClose={() => setBooking(false)} onFormSubmit={submitToHubSpot} />
      </FontProvider>
    </ThemeProvider>
  )
}
