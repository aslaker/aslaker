import { useState } from 'react'
import { FontProvider } from '../context/FontContext'
import { ThemeProvider } from '../context/ThemeContext'
import { AppShell } from './shell'
import { Hero } from './sections/hero'
import { ProjectsGrid } from './sections/projects'
import { AboutGrid } from './sections/about'
import { ConsultingSection } from './sections/consulting'
import { ContactSection, ContactModal } from './sections/contact'
import { SectionDivider } from './ui/SectionDivider'
import { MatrixBackground } from './common/MatrixBackground'
import type { ContactFormData } from '../types'
import { submitToHubSpot } from '../lib/hubspot'
import {
  navigationItems,
  hero,
  socialLinks,
  projects,
  interests,
  consultingIntro,
  services,
  consultingCta,
  localTechLabsCallout,
  topicOptions,
  calendarConfig,
} from '../data/site-data'

export function PortfolioApp() {
  const [isContactModalOpen, setIsContactModalOpen] = useState(false)
  const handleContactClick = () => {
    setIsContactModalOpen(true)
  }

  // Hero: booking a call opens the same booking flow as the other CTAs.
  const handlePrimaryCtaClick = handleContactClick

  const handleSecondaryCtaClick = () => {
    const element = document.querySelector('#projects')
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' })
    }
  }

  const handleContinueToAbout = () => {
    const element = document.querySelector('#about')
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' })
    }
  }

  const handleContinueToConsulting = () => {
    const element = document.querySelector('#consulting')
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' })
    }
  }

  const handleFormSubmit = async (data: ContactFormData) => {
    await submitToHubSpot(data)
  }

  return (
    <ThemeProvider>
      <FontProvider>
        <MatrixBackground />
        <AppShell
          navigationItems={navigationItems}
          socialLinks={socialLinks}
          onBookCall={handleContactClick}
        >
        <Hero
          hero={hero}
          socialLinks={socialLinks}
          onPrimaryCtaClick={handlePrimaryCtaClick}
          onSecondaryCtaClick={handleSecondaryCtaClick}
        />

        <SectionDivider toSection="projects" />

        <ProjectsGrid
          projects={projects}
          onContinueToAbout={handleContinueToAbout}
        />

        <SectionDivider toSection="about" />

        <AboutGrid
          interests={interests}
          onContinueToConsulting={handleContinueToConsulting}
        />

        <SectionDivider toSection="consulting" />

        <ConsultingSection
          intro={consultingIntro}
          services={services}
          cta={consultingCta}
          localTechLabsCallout={localTechLabsCallout}
          onBookConsult={handleContactClick}
        />

        <SectionDivider toSection="contact" />

        <ContactSection
          topicOptions={topicOptions}
          calendarConfig={calendarConfig}
          onContactClick={handleContactClick}
        />

        <ContactModal
          isOpen={isContactModalOpen}
          topicOptions={topicOptions}
          calendarConfig={calendarConfig}
          onClose={() => setIsContactModalOpen(false)}
          onFormSubmit={handleFormSubmit}
        />

        {/* Footer */}
        <footer className="border-t border-zinc-800 bg-zinc-950 py-8">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
              <p className="font-mono text-xs text-zinc-400">
                <span style={{ color: 'var(--theme-primary-darker)' }} aria-hidden="true">&gt;</span> adamslaker.dev
                <span className="text-zinc-500" aria-hidden="true"> | </span>
                Built with Astro, React, and Tailwind CSS
              </p>
              <p className="font-mono text-xs text-zinc-400">
                <span style={{ color: 'var(--theme-secondary-dark)' }} aria-hidden="true">&copy;</span> {new Date().getFullYear()} Adam Slaker
              </p>
            </div>
          </div>
        </footer>
      </AppShell>
      </FontProvider>
    </ThemeProvider>
  )
}
