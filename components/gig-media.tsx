import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { PhotoCarousel, ReelCarousel, YouTubeCarousel } from "./media-carousel"

export interface GigMediaProps {
  artistName: string | null
  venueName: string
  artist: { slug: string | null; videos: { id: string; url: string }[]; reels: string[] } | null
  venue: { photos: string[]; videos: { id: string; url: string }[] }
}

/**
 * Under a gig's details (its event page and its booking page): the artist live (YouTube videos and
 * Instagram reels), then the venue's own photos and videos. Each part shows only if there's something in it.
 */
export default function GigMedia({ artistName, venueName, artist, venue }: GigMediaProps) {
  const hasArtist = !!artist && (artist.videos.length > 0 || artist.reels.length > 0)
  const hasVenue = venue.photos.length > 0 || venue.videos.length > 0
  if (!hasArtist && !hasVenue) return null
  return (
    <div className="space-y-14">
      {hasArtist && (
        <section aria-labelledby="past-shows">
          {/* On phones the Artist page button goes under the name, so a long name keeps whole words */}
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="micro text-[#F4EFE6]/55">Watch before you go</p>
              <h2 id="past-shows" className="title-x mt-2 text-[26px] [hyphens:none] [overflow-wrap:break-word] sm:text-[36px]">
                {artistName} live
              </h2>
            </div>
            {artist.slug && (
              <Link href={`/artists/${artist.slug}`} className="pill-dark micro shrink-0">
                Artist page <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
          </div>
          {artist.videos.length > 0 && (
            <div className="mt-6">
              <YouTubeCarousel videos={artist.videos} label={`${artistName} past shows`} />
            </div>
          )}
          {artist.reels.length > 0 && (
            <div className="mt-6">
              <ReelCarousel reels={artist.reels} label={`${artistName} on Instagram`} />
            </div>
          )}
        </section>
      )}
      {hasVenue && (
        <section aria-labelledby="the-venue">
          <p className="micro text-[#F4EFE6]/55">The venue</p>
          <h2 id="the-venue" className="title-x mt-2 text-[26px] [hyphens:none] [overflow-wrap:break-word] sm:text-[36px]">
            {venueName}
          </h2>
          {venue.photos.length > 0 && (
            <div className="mt-6">
              <PhotoCarousel photos={venue.photos} label={`${venueName} photo`} />
            </div>
          )}
          {venue.videos.length > 0 && (
            <div className="mt-6">
              <YouTubeCarousel videos={venue.videos} label={`${venueName} videos`} />
            </div>
          )}
        </section>
      )}
    </div>
  )
}
