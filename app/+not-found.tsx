import { Redirect } from 'expo-router';

/** A link that no screen knows, such as the one that ends a sign-in in the browser, opens the map. */
export default function NotFound() {
  return <Redirect href="/" />;
}
