using System;
using System.IO;
using System.Text;
using Windows.Media;
using Windows.Media.Core;
using Windows.Media.Playback;
using Windows.Storage.Streams;

namespace WPReloaded
{
    /// <summary>
    /// Keeps the app running while the page has sound to play, also behind another app or on a locked phone, and puts
    /// the video on the lock screen and into the volume panel, with buttons.
    ///
    /// Windows suspends an app that leaves the screen unless a media player of the app's own is playing. The sound here
    /// comes from the web view, which Windows doesn't promise to count, so this class plays silence next to it. That
    /// also bridges the gap between two videos.
    /// </summary>
    public sealed class BackgroundPlayback
    {
        private MediaPlayer _silence;
        private SystemMediaTransportControls _controls;
        private volatile bool _held; // whether the silence is meant to play
        private volatile bool _heard; // whether it has started to
        private volatile bool _interrupted; // whether Windows has paused it
        private string _shown;

        /// <summary>Someone pressed a button outside the app. This doesn't come on the window's thread.</summary>
        public event Action<SystemMediaTransportControlsButton> ButtonPressed;

        /// <summary>
        /// Windows paused the silence, because another app plays something, the phone rings or the headphones are gone.
        /// The sound of the page has to stop as well. This doesn't come on the window's thread.
        /// </summary>
        public event Action Interrupted;

        /// <summary>Makes sure that Windows lets the app run.</summary>
        public void Hold()
        {
            if (_held) return; // a silence that Windows has paused is let go of first, so this doesn't fight with other apps
            if (_silence == null) Create();
            _held = true;
            _interrupted = false;
            _silence.Play();
        }

        /// <summary>Lets Windows suspend the app once it is off the screen.</summary>
        public void Release()
        {
            if (!_held) return;
            _held = _heard = false;
            _silence.Pause();
        }

        private void OnStateChanged(MediaPlaybackSession session, object args)
        {
            var state = session.PlaybackState;
            if (state == MediaPlaybackState.Playing && _interrupted)
            {
                // Windows lets the sound go on by itself, for example when a call is over.
                _interrupted = false;
                _held = _heard = true;
                ButtonPressed?.Invoke(SystemMediaTransportControlsButton.Play);
            }
            else if (state == MediaPlaybackState.Playing)
            {
                _heard = _held;
            }
            else if (state == MediaPlaybackState.Paused && _heard)
            {
                _held = _heard = false;
                _interrupted = true;
                Interrupted?.Invoke();
            }
        }

        /// <summary>Shows a video in the controls, or removes them if there is no title.</summary>
        public void Show(string title, string author, string picture, bool playing)
        {
            if (_controls == null) return; // nothing has played yet
            _controls.IsEnabled = title.Length > 0;
            _controls.PlaybackStatus = title.Length == 0 ? MediaPlaybackStatus.Closed : playing ? MediaPlaybackStatus.Playing : MediaPlaybackStatus.Paused;

            var shown = title + "\n" + author + "\n" + picture;
            if (shown == _shown) return;
            _shown = shown;
            var display = _controls.DisplayUpdater;
            display.ClearAll();
            if (title.Length > 0)
            {
                Uri address;
                display.Type = MediaPlaybackType.Music;
                display.MusicProperties.Title = title;
                display.MusicProperties.Artist = author;
                if (Uri.TryCreate(picture, UriKind.Absolute, out address)) display.Thumbnail = RandomAccessStreamReference.CreateFromUri(address);
            }
            display.Update();
        }

        private void Create()
        {
            _silence = new MediaPlayer { IsLoopingEnabled = true, Source = MediaSource.CreateFromStream(Silence(10), "audio/wav") };
            _silence.CommandManager.IsEnabled = false; // the buttons are for the page, not for the silence
            _silence.PlaybackSession.PlaybackStateChanged += OnStateChanged;
            _controls = _silence.SystemMediaTransportControls;
            _controls.IsPlayEnabled = true;
            _controls.IsPauseEnabled = true;
            _controls.IsNextEnabled = true;
            _controls.IsPreviousEnabled = true;
            _controls.ButtonPressed += (sender, args) => ButtonPressed?.Invoke(args.Button);
        }

        private static IRandomAccessStream Silence(int seconds)
        {
            const int rate = 8000;
            var size = rate * 2 * seconds;
            var file = new MemoryStream();
            using (var writer = new BinaryWriter(file, Encoding.ASCII, true))
            {
                writer.Write(Encoding.ASCII.GetBytes("RIFF"));
                writer.Write(36 + size);
                writer.Write(Encoding.ASCII.GetBytes("WAVEfmt "));
                writer.Write(16);
                writer.Write((short)1); // plain samples
                writer.Write((short)1); // one channel
                writer.Write(rate);
                writer.Write(rate * 2);
                writer.Write((short)2);
                writer.Write((short)16);
                writer.Write(Encoding.ASCII.GetBytes("data"));
                writer.Write(size);
                writer.Write(new byte[size]);
            }
            file.Position = 0;
            return file.AsRandomAccessStream();
        }
    }
}
