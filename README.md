<p align="center">
  <img src="docs/banner.png" alt="WPReloaded: YouTube is back on your Windows phone. Illustration of two phones, one with the app's tile on the Start screen, one playing music while locked.">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Windows_10_Mobile-15063_or_later-12305C" alt="Windows 10 Mobile, build 15063 or later">
  <img src="https://img.shields.io/badge/API_key-not_needed-D9601A" alt="No API key needed">
  <img src="https://img.shields.io/badge/account-optional-D9601A" alt="Account optional">
  <img src="https://img.shields.io/badge/package-under_1_MB-12305C" alt="Package under 1 MB">
</p>

<p align="center">
  <a href="https://github.com/GrzegorzZawada/WPReloaded/releases/latest/download/WPReloaded.zip"><img src="docs/download.png" width="300" alt="Download WPReloaded for Windows 10 Mobile"></a>
</p>

Open YouTube in the browser of a Windows phone, and it tells you that your browser is out of date. **WPReloaded opens the real thing instead**: YouTube's full mobile site, running on the phone itself, with music that keeps playing after you lock the screen.

Your Lumia still has a great screen and a great camera. Now it has YouTube again, too.

## What you get

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="docs/tiles/watch.svg" width="80" alt=""><br>
      <b>All of YouTube</b><br>
      Videos, live streams, Shorts, playlists, search and comments. It's YouTube's own site, not a cut-down copy.
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/tiles/no-key.svg" width="80" alt=""><br>
      <b>No API key</b><br>
      Nothing to register, no daily quota, no settings to fill in. Open the app and watch.
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/tiles/locked.svg" width="80" alt=""><br>
      <b>Plays on when locked</b><br>
      Switch to another app or turn the screen off. The sound goes on, and so does your playlist.
    </td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="docs/tiles/controls.svg" width="80" alt=""><br>
      <b>Lock screen buttons</b><br>
      Title, picture, play, pause and skip, on the lock screen and in the volume panel.
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/tiles/full-screen.svg" width="80" alt=""><br>
      <b>Real full screen</b><br>
      Wide videos turn sideways by themselves, and the screen stays on while you watch.
    </td>
    <td width="33%" align="center" valign="top">
      <img src="docs/tiles/direct.svg" width="80" alt=""><br>
      <b>Straight from YouTube</b><br>
      No server in between, and no tracking added by the app. Your phone talks to YouTube directly.
    </td>
  </tr>
</table>

And the small things that make it feel at home on the phone:

- **Back works the way you expect.** It closes menus and comments first, then goes back a page.
- **An account is optional.** If you do sign in, it happens on Google's own page.
- **YouTube speaks your language**, the one your phone is set to.
- **Links to other sites open in Microsoft Edge**, so your video page stays where it is.
- **No silent failures.** If YouTube can't be reached, the app says so and offers to try again.

## How it works

YouTube turns Windows phones away, but it still serves its full mobile site to older iPhones. WPReloaded asks for that version, adds what the phone's Edge 15 engine is missing, and shows the page under YouTube's own address.

<p align="center">
  <img src="docs/how-it-works.png" alt="WPReloaded on your phone asks YouTube for the page like an older iPhone, gets the full mobile site, adds small fixes for the Edge 15 engine, and shows YouTube on your screen.">
</p>

Everything happens on the phone, in about 2,000 lines of C#, JavaScript and CSS. [`YouTubePages.cs`](WPReloaded/YouTubePages.cs) gets the pages, [`Site`](WPReloaded/Site) holds the fixes, and [`BackgroundPlayback.cs`](WPReloaded/BackgroundPlayback.cs) keeps the music going.

## Put it on your phone

You need a phone with **Windows 10 Mobile build 15063 or later**, a PC and a USB cable.

1. **[Download WPReloaded.zip](https://github.com/GrzegorzZawada/WPReloaded/releases/latest/download/WPReloaded.zip)** and unpack all of it.
2. **Get the installing tool.** It comes with Microsoft's free [Windows 10 SDK](https://developer.microsoft.com/windows/downloads/sdk-archive/), version 10.0.15063. Skip this if you already have it.
3. **Prepare the phone.** Turn on Developer mode under *Settings* > *Update & security* > *For developers*, connect the phone by USB and unlock it.
4. **Install it.** Double-click `Install.cmd` in the unpacked folder and wait for "Done".

**Don't want the SDK?** Copy the unpacked folder to the phone, open it there in File Explorer and tap the WPReloaded file. The [README](Lumia950XL-Installer/README.txt) in the ZIP has the details, and also covers updates and removing the app.

### Or build it yourself

You need **Visual Studio 2017** with its *Universal Windows Platform development* workload and the **Windows 10 SDK 10.0.15063**.

1. **Get the code** and open `WPReloaded.sln`.
2. **Make your own signing certificate**, because mine isn't in the repository. Open `Package.appxmanifest`, go to *Packaging* > *Choose Certificate* > *Configure Certificate*, and create a test certificate.
3. **Build it.** Choose *Release* and *ARM* in the toolbar, then *Build* > *Rebuild Solution*. The finished package lands in the `Lumia950XL-Installer` folder, ready for `Install.cmd`.

## Good to know

- **Tested on a Lumia 950 XL** (build 15254). Other phones with build 15063 or later should work too, but nobody has tried yet. If you do, please [tell me how it went](https://github.com/GrzegorzZawada/WPReloaded/issues).
- **To listen with the screen off**, wait until the video plays, then press the power button.
- **YouTube's ads stay.** The app shows the site as YouTube sends it.
- **It depends on YouTube.** If YouTube stops serving older iPhones one day, the app will need a new idea.

---

<sub>WPReloaded is an unofficial hobby project. It is not affiliated with or endorsed by YouTube, Google or Microsoft. YouTube, Windows and Lumia are trademarks of their owners.</sub>
