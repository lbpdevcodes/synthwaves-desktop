import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { TextButton } from "../components/buttons";
import { PlayIcon } from "../components/icons";
import { Loaded, Note, PageTitle } from "../components/page";
import { EpisodeTiles } from "../components/tiles";
import { useLibrary, type Show } from "../library";
import { episodeLabel, episodeToPlay, seasonsOf, seasonToOpen } from "../videos";

export function ShowPage() {
  const show = useQuery(useLibrary().show(useParams().id!));
  return (
    <Loaded query={show} what="this show" whole>
      {(data) => <Episodes key={data.id} show={data} />}
    </Loaded>
  );
}

// A show opens at the season watched last, with one button for the episode that comes next.
function Episodes({ show: { name, videos } }: { show: Show }) {
  const navigate = useNavigate();
  const [season, setSeason] = useState(() => seasonToOpen(videos));
  const seasons = seasonsOf(videos);
  const next = episodeToPlay(videos);
  return (
    <>
      <PageTitle>{name}</PageTitle>
      {next && (
        <div className="pb-5">
          <TextButton main onClick={() => void navigate(`/videos/${next.id}`)}>
            <PlayIcon className="size-4" />
            {next.position > 0 ? "Continue" : "Play"} {episodeLabel(next).toLowerCase() || next.title}
          </TextButton>
        </div>
      )}
      {seasons.length > 1 && (
        <div role="radiogroup" aria-label="Season" className="flex flex-wrap gap-1 pb-5">
          {seasons.map((one) => (
            <label key={String(one)} className="season">
              <input
                type="radio"
                name="season"
                className="sr-only"
                checked={one === season}
                onChange={() => setSeason(one)}
              />
              {one === null ? "Other" : `Season ${one}`}
            </label>
          ))}
        </div>
      )}
      {videos.length === 0 && <Note>Nothing here is ready to watch yet.</Note>}
      <EpisodeTiles key={String(season)} items={videos.filter((video) => video.season === season)} />
    </>
  );
}
