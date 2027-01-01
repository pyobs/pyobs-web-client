// What stands for a site without a logo: its initials on a colour of its own (SiteLogo.vue).

// "MONET North": MN, "Telescope": TE, "monet.example.org": ME.
export function siteInitials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? []
  const letters = words.length > 1 ? words.slice(0, 2).map((w) => [...w][0]) : [...(words[0] ?? '?')].slice(0, 2)
  return letters.join('').toUpperCase()
}

// Always the same for a domain. Dark enough for white letters.
export function siteColor(domain: string): string {
  let hash = 0
  for (const char of domain.toLowerCase()) hash = (hash * 31 + char.codePointAt(0)!) % 360
  return `hsl(${hash} 45% 35%)`
}
