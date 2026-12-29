import { useCallback } from 'react';
import { BackHandler, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';

/** Android's back button closes what is open on this screen, the last opened first, before it leaves the app. */
export function useBackCloses(open: boolean, close: () => void): void {
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android' || !open) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => back.remove();
  }, [open, close]));
}
