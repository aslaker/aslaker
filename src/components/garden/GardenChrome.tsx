import { useState, type ReactNode } from 'react'
import { FontProvider } from '../../context/FontContext'
import { ThemeProvider } from '../../context/ThemeContext'
import { calendarConfig, socialLinks, topicOptions } from '../../data/site-data'
import { pageNavigation } from '../../data/pages'
import { submitToHubSpot } from '../../lib/hubspot'
import { AppShell } from '../shell'
import { ContactModal } from '../sections/contact'

/** The site header and booking flow around the garden pages, like the about page. */
export function GardenChrome({ children }: { children: ReactNode }) {
	const [booking, setBooking] = useState(false)

	return (
		<ThemeProvider>
			<FontProvider>
				<AppShell navigationItems={pageNavigation('/garden')} socialLinks={socialLinks} onBookCall={() => setBooking(true)}>
					{children}
				</AppShell>
				<ContactModal
					isOpen={booking}
					topicOptions={topicOptions}
					calendarConfig={calendarConfig}
					onClose={() => setBooking(false)}
					onFormSubmit={submitToHubSpot}
				/>
			</FontProvider>
		</ThemeProvider>
	)
}
