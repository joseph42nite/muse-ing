import { describe, it, expect } from "@jest/globals"
import { Practice } from "../app/artist/practice"

// jsdom has no structuredClone; the practice only holds plain data.
globalThis.structuredClone ??= ((v: unknown) => JSON.parse(JSON.stringify(v))) as typeof structuredClone

const start = () => new Practice({ artist: { id: "a1", name: "Asha" }, company: "Hyphening", tipFeePercent: 5, kyc: null })

describe("the tour's practice portal", () => {
  it("takes an artist from a playlist to a show with its songs", () => {
    const p = start()
    expect(p.dashboard().activeGig).toBeNull()
    expect(() => p.playlist({ action: "create", name: " " })).toThrow("Give the playlist a name.")
    const { id } = p.playlist({ action: "create", name: "Retro Hindi" })
    p.playlist({ action: "add_song", playlist_id: id, song_title: "Lag Ja Gale" })
    expect(() => p.playlist({ action: "add_song", playlist_id: id, song_title: "lag ja gale" })).toThrow("already in this playlist")

    const gig = p.artist({ action: "create_gig", title: "Friday", location_name: "Toit", date: new Date().toISOString() })
    expect(p.progress()).toMatchObject({ hasPlaylistSong: true, hasShow: true, hasSetlist: false })
    expect(p.playlist({ action: "load_into_show", playlist_id: id, event_id: gig.id })).toMatchObject({ added: 1, already: 0 })
    expect(p.playlist({ action: "load_into_show", playlist_id: id, event_id: gig.id })).toMatchObject({ added: 0, already: 1 })
    const [song] = p.dashboard().artistPlaylist
    p.artist({ action: "set_now_playing", request_id: song.id })
    expect(p.progress().hasPlayed).toBe(true)
  })

  it("sends one request and one tip, and follows what the artist does with them", () => {
    const p = start()
    p.artist({ action: "create_gig", title: "Friday", location_name: "Toit", date: new Date().toISOString() })
    expect(p.progress().answered).toBe(false)
    p.sendRequest()
    p.sendRequest()
    const batches = p.dashboard().pendingBatches
    expect(batches).toHaveLength(1)
    p.artist({ action: "confirm_song", request_id: batches[0].songs[0].id })
    expect(p.progress()).toMatchObject({ answered: true, accepted: true, acceptedPlayed: false })
    expect(p.dashboard().upvotedQueue).toHaveLength(1)

    p.sendTip()
    p.sendTip()
    expect(p.dashboard().earnings).toMatchObject({ tips_today: 95, total_due: 95 })
  })

  it("takes an added enquiry without sending it anywhere", () => {
    const p = start()
    expect(() => p.artist({ action: "add_enquiry", name: "Nisha" })).toThrow("phone number")
    p.artist({ action: "add_enquiry", name: "Nisha Rao", phone: "9000000012" })
    expect(p.dashboard().enquiries).toHaveLength(2)
    expect(p.dashboard().enquiries[0]).toMatchObject({ first_name: "Nisha", added_by: "artist" })
  })

  it("has nothing to play next when the request is passed", () => {
    const p = start()
    p.artist({ action: "create_gig", title: "Friday", location_name: "Toit", date: new Date().toISOString() })
    p.sendRequest()
    p.artist({ action: "decline_batch", batch_id: p.dashboard().pendingBatches[0].id })
    expect(p.progress()).toMatchObject({ answered: true, accepted: false })
  })
})
