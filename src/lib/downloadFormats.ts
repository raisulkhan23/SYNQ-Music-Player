import {
  AUDIO_FORMATS,
  getDownloadProvider,
  type AudioFormat,
  type DownloadProviderId,
} from "@/lib/downloadProviders";

/**
 * Download format choices.
 *
 * SYNQ's download engine hands the provider's granted file straight to native
 * storage and inspects its bytes — it neither transcodes nor re-containers.
 * So there are exactly two honest kinds of option:
 *
 *  - the artist's ORIGINAL file, which is what every download produces;
 *  - a concrete container, which is only a real choice when the provider
 *    serves exactly that one container (Jamendo's download grant is MP3).
 *
 * Everything else is listed but visibly unavailable with the reason, instead
 * of pretending a radio button changes bytes the server never re-encodes.
 */

export type DownloadFormatId = "original" | AudioFormat;

export interface DownloadFormatOption {
  id: DownloadFormatId;
  label: string;
  detail: string;
  available: boolean;
}

const FORMAT_LABEL: Record<AudioFormat, string> = {
  mp3: "MP3",
  m4a: "M4A",
  aac: "AAC",
  flac: "FLAC",
  wav: "WAV",
  ogg: "OGG",
};

export const ORIGINAL_FORMAT_ID: DownloadFormatId = "original";

export function downloadFormatOptions(
  providerId: DownloadProviderId | null | undefined,
): DownloadFormatOption[] {
  const provider = getDownloadProvider(providerId);
  const served = provider?.formats ?? [];

  // A provider that serves exactly one container lets us name the real file
  // in the original option, so "MP3" is not a separate, identical-looking
  // choice — it is the description of the only thing that can be produced.
  const onlyContainer = served.length === 1 ? served[0] : null;
  const containerName = onlyContainer ? FORMAT_LABEL[onlyContainer] : null;

  const options: DownloadFormatOption[] = [
    {
      id: ORIGINAL_FORMAT_ID,
      label: containerName ? `Original (${containerName})` : "Original file",
      detail: containerName
        ? `The ${containerName} file the artist published — saved byte-for-byte, no re-encode.`
        : "The exact file the artist published — saved byte-for-byte, no re-encode.",
      available: true,
    },
  ];

  for (const format of AUDIO_FORMATS) {
    const label = FORMAT_LABEL[format];
    options.push({
      id: format,
      label,
      detail: `Not available — SYNQ saves the artist's original file and does not transcode on your device.`,
      available: false,
    });
  }

  return options;
}

export function defaultDownloadFormat(
  providerId: DownloadProviderId | null | undefined,
): DownloadFormatId {
  const options = downloadFormatOptions(providerId);
  return options.find((option) => option.available)?.id ?? ORIGINAL_FORMAT_ID;
}
