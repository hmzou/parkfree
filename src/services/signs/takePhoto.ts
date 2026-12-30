import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { readJson, removeKeys, writeJson } from '../storage';

/** Taking the photo of a sign with the phone's camera, or choosing one. */

export interface Photo {
  uri: string;
  source: 'camera' | 'gallery';
}

/** The street the driver tapped before, when there is one */
interface Tapped {
  lat: number;
  lng: number;
}

/**
 * On a phone short of memory, Android ends the app while the camera is open.
 * The photo is on the phone then, but nobody waits for it any more. So this
 * keeps what the driver was doing until the camera answers.
 */
const STORAGE_KEY = 'scan_camera_v1';
/** Where expo-image-picker lets the camera put its photos */
const CAMERA_FOLDER = 'ImagePicker';
/** After this the driver has moved on, and the place of the photo with them */
const TOO_LATE_MS = 10 * 60_000;

/** Null when the driver changed their mind. */
export async function takePhoto(source: Photo['source'], tapped: Tapped | null): Promise<Photo | null> {
  const canBeEnded = Platform.OS === 'android' && source === 'camera';
  if (canBeEnded) {
    await writeJson(STORAGE_KEY, { openedAt: Date.now(), tapped: tapped && { lat: tapped.lat, lng: tapped.lng } });
  }
  // The photo as it is: a small red ring doesn't survive being compressed again. An iPhone's camera gives no file to keep
  const quality = Platform.OS === 'ios' && source === 'camera' ? 0.9 : 1;
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality, exif: false };
  try {
    const { canceled, assets } = source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
    return canceled || !assets[0] ? null : { uri: assets[0].uri, source };
  } finally {
    if (canBeEnded) void removeKeys(STORAGE_KEY);
  }
}

/** The camera makes its file before the photo is taken, so an empty one is a driver who changed their mind. */
function newestPhoto(since: number): string | null {
  const folder = new Directory(Paths.cache, CAMERA_FOLDER);
  if (!folder.exists) return null;
  const photos = folder.list().flatMap(file => {
    if (!(file instanceof File)) return [];
    const { size, modificationTime } = file.info();
    return size && modificationTime && modificationTime >= since ? [{ uri: file.uri, modificationTime }] : [];
  });
  return photos.sort((a, b) => b.modificationTime - a.modificationTime)[0]?.uri ?? null;
}

let fromBefore: Photo | null = null;

/**
 * Looks for a photo from just before the app was ended. Gives the street that
 * was tapped, or null when there is no such photo. The scan screen collects it.
 */
export async function findPhotoFromBefore(): Promise<{ tapped: Tapped | null } | null> {
  if (Platform.OS !== 'android') return null;
  const open = await readJson(STORAGE_KEY) as { openedAt: number; tapped: Tapped | null } | null;
  if (!open) return null;
  void removeKeys(STORAGE_KEY);
  try {
    // Some phones keep the time of a file in whole seconds
    const uri = newestPhoto(Math.max(open.openedAt - 1000, Date.now() - TOO_LATE_MS));
    if (!uri) return null;
    fromBefore = { uri, source: 'camera' };
    return { tapped: open.tapped };
  } catch (err) {
    console.warn('No photo from before:', err);
    return null;
  }
}

export function collectPhotoFromBefore(): Photo | null {
  const photo = fromBefore;
  fromBefore = null;
  return photo;
}
