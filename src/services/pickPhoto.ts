import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

/** A photo to send along with a message. Signs that have to be read go through signs/takePhoto.ts. */

export interface PickedPhoto {
  uri: string;
  /** Wider than high */
  wide: boolean;
}

/** Clear enough to see what is going on, small enough for a phone connection */
const LONG_SIDE = 1280;
/** firestore.rules take 900,000 characters */
const MOST_CHARACTERS = 880_000;

/** Null when the person changed their mind. */
export async function pickPhoto(source: 'camera' | 'gallery'): Promise<PickedPhoto | 'denied' | null> {
  if (source === 'camera' && Platform.OS !== 'web') {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) return 'denied';
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false };
  const { canceled, assets } = source === 'camera'
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  const asset = canceled ? null : assets[0];
  return asset ? { uri: asset.uri, wide: asset.width > asset.height } : null;
}

/** The photo as it is sent: small, and without what the camera wrote into it, such as the place. */
export async function photoToSend({ uri, wide }: PickedPhoto): Promise<string> {
  for (const compress of [0.55, 0.3]) {
    const { base64 } = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: wide ? { width: LONG_SIDE } : { height: LONG_SIDE } }],
      { compress, format: ImageManipulator.SaveFormat.JPEG, base64: true },
    );
    if (base64 && base64.length <= MOST_CHARACTERS) return base64;
  }
  throw new Error('The photo stays too large');
}
