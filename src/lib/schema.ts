/** JSON-LD for the site, linked by @id so search engines see one person. */

import { identity, services, socialLinks } from '../data/site-data'
import type { Writing } from '../types'

const PERSON_ID = `${identity.url}/#person`
const WEBSITE_ID = `${identity.url}/#website`
const BUSINESS_ID = `${identity.business.url}/#organization`
const PROFILE_IDS = ['github', 'linkedin']

type Node = Record<string, unknown>

const person = (): Node => ({
  '@type': 'Person',
  '@id': PERSON_ID,
  name: identity.name,
  url: `${identity.url}/about`,
  jobTitle: identity.jobTitles,
  address: {
    '@type': 'PostalAddress',
    addressLocality: identity.location.city,
    addressRegion: identity.location.region,
    addressCountry: identity.location.country,
  },
  worksFor: { '@id': BUSINESS_ID },
  knowsAbout: identity.knowsAbout,
  sameAs: socialLinks.filter((link) => PROFILE_IDS.includes(link.id)).map((link) => link.url),
})

const business = (): Node => ({
  '@type': 'Organization',
  '@id': BUSINESS_ID,
  name: identity.business.name,
  url: identity.business.url,
})

const website = (): Node => ({
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  name: identity.name,
  url: `${identity.url}/`,
  publisher: { '@id': PERSON_ID },
})

const breadcrumbs = (trail: [name: string, url: string][]): Node => ({
  '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, item], index) => ({ '@type': 'ListItem', position: index + 1, name, item })),
})

const graph = (...nodes: Node[]): Node => ({ '@context': 'https://schema.org', '@graph': nodes })

const home: [string, string] = ['Home', `${identity.url}/`]
const blog: [string, string] = ['Blog', `${identity.url}/blog`]

export const siteGraph = () => graph(person(), business(), website())

export const blogIndexGraph = () => graph(person(), business(), website(), breadcrumbs([home, blog]))

export function blogPostGraph(post: { writing: Writing; url: string; description: string; image: string }) {
  const { writing, url, description, image } = post
  return graph(
    person(),
    business(),
    website(),
    {
      '@type': 'BlogPosting',
      '@id': `${url}#post`,
      mainEntityOfPage: url,
      isPartOf: { '@id': WEBSITE_ID },
      headline: writing.title,
      description,
      image,
      datePublished: writing.publishedAt,
      dateModified: writing.updatedAt ?? writing.publishedAt,
      author: { '@type': 'Person', '@id': PERSON_ID, name: identity.name, url: `${identity.url}/about` },
      keywords: writing.tags,
    },
    breadcrumbs([home, blog, [writing.title, url]]),
  )
}

const AREAS = ['Madison, Wisconsin', 'Dane County, Wisconsin', 'Milwaukee, Wisconsin', 'Midwest', 'United States']

export const profileGraph = () =>
  graph(
    person(),
    business(),
    website(),
    { '@type': 'ProfilePage', '@id': `${identity.url}/about`, mainEntity: { '@id': PERSON_ID } },
    breadcrumbs([home, ['About', `${identity.url}/about`]]),
  )

export const consultingGraph = () =>
  graph(
    person(),
    business(),
    website(),
    ...services.map((service) => ({
      '@type': 'Service',
      '@id': `${identity.url}/consulting#${service.id}`,
      name: service.title,
      description: service.description,
      url: `${identity.url}/consulting`,
      provider: { '@id': BUSINESS_ID },
      areaServed: AREAS,
    })),
    breadcrumbs([home, ['Consulting', `${identity.url}/consulting`]]),
  )

/** Serialized for a script tag: post text can't close it early. */
export function toJsonLd(data: Node): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
