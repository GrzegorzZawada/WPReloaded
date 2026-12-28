WPRELOADED FOR LUMIA 950 XL

Install or update from this PC (no debugging)
  1. On the phone, turn on Developer mode:
     Settings > Update & security > For developers > Developer mode.
  2. Connect the phone by USB and unlock it.
  3. Double-click Install.cmd and wait for "Done".
  If Visual Studio put the app on the phone, Install.cmd can't update it.
  Use Visual Studio then: choose Release, ARM and Device, keep the phone
  unlocked, and choose Build > Deploy Solution.

Make a new version in Visual Studio 2017
  1. Open Package.appxmanifest, go to the Packaging tab and raise the Version.
     The phone rejects a changed app that has the same version number.
     The version in AssemblyInfo.cs does not count.
  2. In the toolbar, choose Release and ARM.
  3. Choose Build > Rebuild Solution.
     The new package replaces the old one in this folder.
  4. Run Install.cmd as above.

Install from the phone, if the PC can't reach it
  1. Turn on Developer mode as above.
  2. Copy this folder to the phone or its SD card.
  3. Open the folder in File Explorer on the phone and tap the WPReloaded file.
     If the app doesn't appear after a minute, tap the three files in
     Dependencies, then tap the WPReloaded file again.

Remove the app
  Press and hold WPReloaded in the phone's app list, then tap Uninstall.
