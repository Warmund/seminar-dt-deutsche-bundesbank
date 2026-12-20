import type { Language } from './study-i18n'

type Labels = Record<string, [string, string]>

const fields: Labels = {
  name: ['Name', 'Name'], brand: ['Marke', 'Brand'], operator: ['Betreiber', 'Operator'],
  shop: ['Geschäft', 'Shop'], office: ['Büro', 'Office'], amenity: ['Einrichtung', 'Amenity'],
  craft: ['Handwerk', 'Craft'], industrial: ['Industrie', 'Industry'], landuse: ['Flächennutzung', 'Land use'],
  building: ['Gebäudeart', 'Building type'], tourism: ['Tourismus', 'Tourism'], leisure: ['Freizeit', 'Leisure'],
  healthcare: ['Gesundheit', 'Healthcare'], description: ['Beschreibung', 'Description'],
  produce: ['Erzeugnisse', 'Produce'], product: ['Produkte', 'Products'], resource: ['Rohstoff', 'Resource'],
  'addr:country': ['Land', 'Country'], power: ['Energie', 'Power'], man_made: ['Bauwerk', 'Structure'],
  cuisine: ['Küche', 'Cuisine'], opening_hours: ['Öffnungszeiten', 'Opening hours'],
  phone: ['Telefon', 'Phone'], email: ['E-Mail', 'Email'], fax: ['Fax', 'Fax'],
  wheelchair: ['Rollstuhlzugang', 'Wheelchair access'], source: ['Quelle', 'Source'],
  'source:date': ['Quellenstand', 'Source date'], 'ref:FR:CRTA': ['CRTA-Kennung', 'CRTA reference'],
}

const categories: Labels = {
  planetarium: ['Planetarium', 'Planetarium'], restaurant: ['Restaurant', 'Restaurant'],
  public: ['Öffentlich', 'Public'], commercial: ['Gewerblich', 'Commercial'],
  winery: ['Weingut', 'Winery'], metal_construction: ['Metallbau', 'Metal construction'],
  regional: ['Regional', 'Regional'], heuriger: ['Heuriger', 'Wine tavern'],
  quarry: ['Abbaustätte', 'Quarry'], fitness_centre: ['Fitnessstudio', 'Fitness centre'],
  water_utility: ['Wasserversorger', 'Water utility'], it: ['IT', 'IT'], gravel: ['Kies', 'Gravel'],
  mobile_phone: ['Mobiltelefonladen', 'Mobile phone shop'], alcohol: ['Handel mit alkoholischen Getränken', 'Liquor store'],
  apartment: ['Ferienwohnung', 'Holiday apartment'], museum: ['Museum', 'Museum'],
  yes: ['Ja', 'Yes'], no: ['Nein', 'No'], limited: ['Eingeschränkt', 'Limited'],
  bakery: ['Bäckerei', 'Bakery'], cafe: ['Café', 'Café'], supermarket: ['Supermarkt', 'Supermarket'],
}

const coded = new Set(['shop', 'office', 'amenity', 'craft', 'industrial', 'landuse', 'building', 'tourism',
  'leisure', 'healthcare', 'produce', 'product', 'resource', 'power', 'man_made', 'cuisine', 'wheelchair'])

export function osmRows(tags: Record<string, unknown>, language: Language) {
  const index = language === 'de' ? 0 : 1
  const rows: [string, string][] = []
  for (const [key, raw] of Object.entries(tags)) {
    const field = key.replace(/^contact:/, '')
    if (/^(website|url)(:|$)/.test(field) || /^addr:(street|housenumber|postcode|city)$/.test(key)) continue
    let value = String(raw ?? '').trim()
    if (!value) continue
    if (field === 'addr:country' && /^[a-z]{2}$/i.test(value)) {
      value = new Intl.DisplayNames(language, { type: 'region' }).of(value.toUpperCase()) ?? value
    } else if (coded.has(field)) {
      value = value.split(';').map(part => {
        const code = part.trim()
        return Object.hasOwn(categories, code) ? categories[code][index] : code.replaceAll('_', ' ')
      }).join(', ')
    }
    const label = Object.hasOwn(fields, field) ? fields[field][index] : field.replace(/[:_]/g, ' ')
    rows.push([label, value])
  }
  const street = [tags['addr:street'], tags['addr:housenumber']].join(' ').trim()
  const city = [tags['addr:postcode'], tags['addr:city']].join(' ').trim()
  if (street) rows.push([language === 'de' ? 'Straße' : 'Street', street])
  if (city) rows.push([language === 'de' ? 'Ort' : 'City', city])
  return rows
}
