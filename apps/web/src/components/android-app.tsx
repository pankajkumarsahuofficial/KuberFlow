/** The signed Android app, built from apps/android. Replace the file in public/ when a new version is built. */
const APK = "/KuberFloww.apk";

/** Hidden inside the installed app, where it is of no use. */
export function AndroidAppButton() {
  return (
    <a
      href={APK}
      download="KuberFloww.apk"
      className="rounded-lg border border-emerald-700 px-5 py-3 text-center font-medium text-emerald-700 app:hidden dark:text-emerald-400"
    >
      Download the Android app
    </a>
  );
}

export function AndroidAppHelp() {
  return (
    <p className="text-sm opacity-70 app:hidden">
      On your Android phone, open the downloaded file and tap Install. If the phone asks, allow installs from your browser. Already have the app? This
      installs over it.
    </p>
  );
}
