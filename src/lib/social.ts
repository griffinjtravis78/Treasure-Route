/** Treasure Route's social profiles. Add a profile here and it shows in the site footer. */
export type SocialNetwork = 'facebook' | 'instagram' | 'tiktok' | 'youtube' | 'x' | 'pinterest'

export interface SocialProfile {
  network: SocialNetwork
  label: string
  url: string
}

export const SOCIAL_PROFILES: SocialProfile[] = [
  { network: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/profile.php?id=61597167333428' },
]
