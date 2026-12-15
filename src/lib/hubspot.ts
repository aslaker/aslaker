import type { ContactFormData } from '../types'

/** Sends the contact form to HubSpot. */
export async function submitToHubSpot(data: ContactFormData): Promise<void> {
  const PORTAL_ID = '244730943'
  const FORM_ID = 'b37ab0cf-6d37-4402-84bd-db2f039e971e'

  const nameParts = data.name.trim().split(/\s+/)
  const firstName = nameParts[0] || ''
  const lastName = nameParts.slice(1).join(' ') || ''

  const response = await fetch(
    `https://api.hsforms.com/submissions/v3/integration/submit/${PORTAL_ID}/${FORM_ID}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: [
          { name: 'firstname', value: firstName },
          { name: 'lastname', value: lastName },
          { name: 'email', value: data.email },
          { name: 'company', value: data.company || '' },
          { name: 'topic', value: data.topic },
          { name: 'message', value: data.message },
        ],
      }),
    }
  )

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}))
    console.error('HubSpot submission failed:', errorData)
    throw new Error('Failed to submit form')
  }
}
