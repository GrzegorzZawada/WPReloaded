using System;
using System.Linq;
using System.Threading.Tasks;
using Windows.ApplicationModel;
using Windows.Data.Json;
using Windows.Graphics.Display;
using Windows.Media;
using Windows.Storage;
using Windows.System;
using Windows.System.Display;
using Windows.UI.Core;
using Windows.UI.ViewManagement;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;
using Windows.UI.Xaml.Media;
using Windows.UI.Xaml.Navigation;
using Windows.Web;
using Windows.Web.Http.Filters;

namespace WPReloaded
{
    /// <summary>A browser for one site, the mobile version of YouTube. See YouTubePages for how its pages get here.</summary>
    public sealed partial class MainPage : Page
    {
        private const string Offline = "YouTube can't be reached. Is the phone online?";
        private const string NotStarting = "YouTube isn't starting.";

        // How long YouTube's scripts may take to start before the app says that something is wrong.
        private static readonly TimeSpan Patience = TimeSpan.FromSeconds(45);

        // How long the app stays awake without sound, so that the next video can start in the background.
        private static readonly TimeSpan LongestGap = TimeSpan.FromSeconds(60);

        // Sound that ends this soon after the app has left the screen, without anyone asking, ended because of that.
        private static readonly TimeSpan Suspicious = TimeSpan.FromSeconds(10);

        // How long the web engine may need to play again after Windows had suspended the app.
        private static readonly TimeSpan Waking = TimeSpan.FromSeconds(10);

        private static readonly TimeSpan Usually = TimeSpan.FromSeconds(1);
        private static readonly TimeSpan Often = TimeSpan.FromMilliseconds(250);

        // What the app was doing in the background. It outlives the app, in case Windows closes it there.
        private const string RecordName = "background";
        private static readonly TimeSpan BetweenRecords = TimeSpan.FromSeconds(15);

        private readonly DispatcherTimer _check = new DispatcherTimer { Interval = Usually };
        private bool _checking;
        private readonly BackgroundPlayback _background = new BackgroundPlayback();
        private bool _hasSound; // whether the page was playing something audible at the last check
        private DateTime _lastSound;
        private DateTime? _leftAt; // when the app left the screen, if it is off it now
        private bool _justLeft; // whether the page hasn't been asked since
        private DateTime _awakeAt; // until when the app helps the web engine to play again
        private bool _soundWanted; // whether the page should be heard, or is about to go on
        private string _whyStopped;
        private DateTime _recordedAt; // when the record was written, if there is one
        private readonly DisplayRequest _screenRequest = new DisplayRequest();
        private bool _screenStaysOn;

        private YouTubePages _pages;
        private Uri _nextAddress;
        private Task<YouTubePage> _next; // the page that takes the small one's place, if it has been asked for already
        private bool _arrived; // whether the page being loaded has come
        private DateTime _shownAt;
        private Uri _retry; // what "Try again" opens
        private bool _toldFailure; // whether the visitor knows that some of the app's scripts don't work

        public MainPage()
        {
            InitializeComponent();
            SystemNavigationManager.GetForCurrentView().BackRequested += OnBackRequested;
            _check.Tick += OnCheck;
            _background.ButtonPressed += OnButtonPressed;
            _background.Interrupted += OnInterrupted;
            Application.Current.EnteredBackground += OnEnteredBackground;
            Application.Current.LeavingBackground += OnLeavingBackground;
            Application.Current.Suspending += OnSuspending;
            Application.Current.Resuming += OnResuming;
        }

        protected override async void OnNavigatedTo(NavigationEventArgs e)
        {
            // Read before anything is waited for, because the app arriving on the screen clears it.
            var record = ApplicationData.Current.LocalSettings.Values[RecordName] as string;
            if (record != null) _recordedAt = DateTime.Now;
            var files = await Task.WhenAll(new[] { "app.js", "pull.js", "speed.js", "phone.js", "styles.js", "phone.css" }.Select(ReadSiteFileAsync));
            _pages = new YouTubePages(new HttpBaseProtocolFilter { AllowUI = false }, files.Take(files.Length - 1).ToArray(), files.Last());
            Open(YouTubePages.Home);
            _check.Start();
            if (record != null && !(e.Parameter is bool && (bool)e.Parameter)) ShowStopped("Windows closed the app. " + record);
        }

        private static async Task<string> ReadSiteFileAsync(string name)
        {
            return await FileIO.ReadTextAsync(await StorageFile.GetFileFromApplicationUriAsync(new Uri("ms-appx:///Site/" + name)));
        }

        private void Open(Uri address)
        {
            ShowWaiting();
            Browser.Navigate(YouTubePages.IsYouTubePage(address) ? YouTubePages.SmallPage(address) : address);
        }

        private void OnNavigationStarting(WebView sender, WebViewNavigationStartingEventArgs args)
        {
            // This also happens for moves within a page, which YouTube handles itself.
            _arrived = false;
            if (args.Uri == null || !args.Uri.Scheme.StartsWith("http")) return;
            if (YouTubePages.IsDesktopSite(args.Uri))
            {
                // YouTube's "Open App" falls back on this. It is better to stay where we are.
                args.Cancel = true;
            }
            else if (!YouTubePages.BelongsHere(args.Uri))
            {
                args.Cancel = true;
                OpenElsewhere(args.Uri);
            }
            else if (YouTubePages.IsSmallPage(args.Uri))
            {
                // Both pages come at the same time, which is faster than one after the other.
                _nextAddress = YouTubePages.WantedPage(args.Uri);
                _next = _pages.GetAsync(_nextAddress);
            }
        }

        private void OnContentLoading(WebView sender, WebViewContentLoadingEventArgs args)
        {
            // YouTube also sends visitors here by itself, for example after they have signed in. The cover doesn't go up any
            // earlier, because nothing tells the app if someone goes back before the small page has come.
            if (YouTubePages.IsSmallPage(args.Uri)) ShowWaiting();
        }

        private async void OnDomContentLoaded(WebView sender, WebViewDOMContentLoadedEventArgs args)
        {
            _arrived = true;
            if (args.Uri != null && YouTubePages.IsYouTubePage(args.Uri))
            {
                var fixes = await RunAsync("String(window.wprFixes)");
                if (fixes != "new" && YouTubePages.IsSmallPage(args.Uri))
                {
                    await ReplaceAsync(args.Uri);
                    return;
                }
                if (fixes == "old" || fixes == "undefined")
                {
                    // This is an old copy, or a page that YouTube let the phone have, which won't get far without the
                    // fixes. Being replaced rather than left, it won't be in the way of Back.
                    ShowWaiting();
                    await RunAsync("location.replace('" + YouTubePages.SmallPage(args.Uri).AbsoluteUri + "')");
                    return;
                }
            }
            ShowPage();

            var failed = await RunAsync("window.wprFailed || ''");
            if (failed.Length == 0 || _toldFailure) return;
            _toldFailure = true;
            ShowNotice("Something in the app doesn't work on this phone.", failed);
        }

        /// <summary>Gets the page that the small one stands in for, and puts it in its place.</summary>
        private async Task ReplaceAsync(Uri smallPage)
        {
            // The web view goes on showing the small page until it has drawn the other one, which can take a phone some
            // seconds. Empty and in the color of the cover, it looks as if the cover were still there.
            var color = ((SolidColorBrush)Cover.Background).Color;
            await RunAsync(string.Format("document.documentElement.innerHTML = '<body style=\"background:#{0:x2}{1:x2}{2:x2}\">'", color.R, color.G, color.B));

            var address = YouTubePages.WantedPage(smallPage);
            YouTubePage page;
            try
            {
                var next = address == _nextAddress ? _next : _pages.GetAsync(address);
                _nextAddress = null;
                _next = null;
                page = await next;
            }
            catch (Exception ex)
            {
                if (Browser.Source == smallPage) ShowProblem(Offline, ex.Message.Trim(), address);
                return;
            }
            if (Browser.Source != smallPage) return; // the visitor has moved on

            if (!YouTubePages.IsYouTubePage(page.Address))
            {
                // YouTube wants something first, such as an answer about cookies.
                Browser.Navigate(page.Address);
                return;
            }
            try
            {
                await Browser.InvokeScriptAsync("eval", new[] { YouTubePages.ShowScript });
                await Browser.InvokeScriptAsync("wprShow", new[] { page.Address.AbsoluteUri, page.Html });
                ShowPage(false);
            }
            catch (Exception ex)
            {
                ShowProblem(NotStarting, ex.Message.Trim(), address);
            }
        }

        private void OnNavigationCompleted(WebView sender, WebViewNavigationCompletedEventArgs args)
        {
            // A site can also answer with an error, but then it sends a page that explains it.
            if (args.IsSuccess || _arrived || args.WebErrorStatus == WebErrorStatus.OperationCanceled) return;
            Cover.Visibility = Visibility.Visible;
            ShowProblem(Offline, args.WebErrorStatus.ToString(), args.Uri == null ? YouTubePages.Home : YouTubePages.WantedPage(args.Uri));
        }

        private void OnNewWindowRequested(WebView sender, WebViewNewWindowRequestedEventArgs args)
        {
            args.Handled = true;
            if (args.Uri == null || !args.Uri.Scheme.StartsWith("http")) return;
            if (YouTubePages.BelongsHere(args.Uri)) Open(args.Uri);
            else OpenElsewhere(args.Uri);
        }

        private void OnUnsupportedUriSchemeIdentified(WebView sender, WebViewUnsupportedUriSchemeIdentifiedEventArgs args)
        {
            // YouTube tries to open its iPhone app. Without this, Windows would offer to look for one in the Store.
            args.Handled = true;
        }

        private static void OpenElsewhere(Uri address)
        {
            var later = Launcher.LaunchUriAsync(YouTubePages.Destination(address));
        }

        private async void OnBackRequested(object sender, BackRequestedEventArgs e)
        {
            if (Browser.ContainsFullScreenElement)
            {
                e.Handled = true;
                await RunAsync("wprLeaveFullScreen()");
            }
            else if (Browser.CanGoBack)
            {
                e.Handled = true;
                if (await RunAsync("String(wprClosePanel())") != "true" && Browser.CanGoBack) Browser.GoBack();
            }
        }

        private async void OnFullScreenChanged(WebView sender, object args)
        {
            var view = ApplicationView.GetForCurrentView();
            if (!sender.ContainsFullScreenElement)
            {
                view.ExitFullScreenMode();
                DisplayInformation.AutoRotationPreferences = DisplayOrientations.None;
                return;
            }

            view.TryEnterFullScreenMode();
            var isWide = await RunAsync("String(wprIsWide())");
            if (isWide == "true" && sender.ContainsFullScreenElement)
            {
                DisplayInformation.AutoRotationPreferences = DisplayOrientations.Landscape | DisplayOrientations.LandscapeFlipped;
            }
        }

        private async void OnCheck(object sender, object e)
        {
            await CheckAsync();
        }

        /// <summary>Keeps the screen on while a video plays and the app awake while it can be heard, and notices when YouTube doesn't start.</summary>
        private async Task CheckAsync()
        {
            if (_checking) return; // the page is slow to answer
            _checking = true;
            JsonObject now;
            try
            {
                // A page on its way out may never answer.
                var loud = _soundWanted && (_leftAt != null || DateTime.Now < _awakeAt);
                var asking = RunAsync("window.wprNow ? wprNow(" + (loud ? "true" : "false") + ") : ''");
                await Task.WhenAny(asking, Task.Delay(TimeSpan.FromSeconds(5)));
                if (!asking.IsCompleted)
                {
                    // It is busy, which doesn't mean that it is silent.
                    if (DateTime.Now - _lastSound > LongestGap) LetGo();
                    return;
                }
                if (!JsonObject.TryParse(asking.Result, out now)) now = new JsonObject();
            }
            finally
            {
                _checking = false;
            }

            var state = now.GetNamedString("state", "");
            KeepScreenOn(state == "playing" && _leftAt == null);
            await KeepSoundAsync(now);

            if (Cover.Visibility == Visibility.Visible) return;
            if (state != "loading")
            {
                Problem.Visibility = Visibility.Collapsed;
                Ring.IsActive = false;
            }
            else if (DateTime.Now - _shownAt > Patience) ShowProblem(NotStarting, await RunAsync("wprErrors()"), Browser.Source);
        }

        private async Task KeepSoundAsync(JsonObject now)
        {
            var waking = DateTime.Now < _awakeAt;
            var pace = waking ? Often : Usually;
            if (_check.Interval != pace) _check.Interval = pace;

            var had = _hasSound;
            var cut = now.GetNamedBoolean("cut", false);
            var next = now.GetNamedBoolean("next", false);
            _hasSound = now.GetNamedBoolean("sound", false);
            if (_hasSound) _lastSound = DateTime.Now;
            // What plays when the app leaves the screen is what the visitor wants, even if the engine pauses it right then.
            if (_leftAt == null && !waking || _justLeft) _soundWanted = next || had && cut;
            _justLeft = false;
            if (_hasSound) _soundWanted = true;
            else if (DateTime.Now - _lastSound > LongestGap) _soundWanted = false;

            if (_hasSound) _whyStopped = null;
            if (_hasSound) _background.Hold();
            else if (!_soundWanted) _background.Release();
            // A page that is changing has no title. The controls stay as they are until the next one is there.
            var title = now.GetNamedString("title", "");
            if (title.Length > 0 || _leftAt == null) _background.Show(title, now.GetNamedString("author", ""), now.GetNamedString("picture", ""), _hasSound);

            if (waking && cut && _soundWanted) await RunAsync("wprGoOn()");
            if (_leftAt == null) return;
            if (!_hasSound) KeepRecord(null);
            else if (DateTime.Now - _recordedAt > BetweenRecords) KeepRecord(Describe());
            if (_hasSound || next || !_soundWanted) return;
            if (waking || DateTime.Now - _leftAt < Suspicious) _whyStopped = (cut ? "The web engine" : "The page") + " paused the video. " + Describe();
        }

        private void LetGo()
        {
            _hasSound = _soundWanted = false;
            _background.Release();
        }

        private async void OnEnteredBackground(object sender, EnteredBackgroundEventArgs e)
        {
            var deferral = e.GetDeferral();
            _leftAt = DateTime.Now;
            _whyStopped = null;
            _justLeft = true;
            // Windows can suspend the app as soon as this is over, and it doesn't wait for long.
            await Task.WhenAny(CheckAgainAsync(), Task.Delay(TimeSpan.FromSeconds(3)));
            deferral.Complete();
        }

        /// <summary>Doesn't rely on an answer that is still on its way, because a video may have started since the question.</summary>
        private async Task CheckAgainAsync()
        {
            while (_checking) await Task.Delay(50);
            await CheckAsync();
        }

        private void OnLeavingBackground(object sender, LeavingBackgroundEventArgs e)
        {
            _leftAt = null;
            KeepRecord(null);
            if (_whyStopped != null) ShowStopped(_whyStopped);
            _whyStopped = null;
        }

        private void OnSuspending(object sender, SuspendingEventArgs e)
        {
            if (_hasSound) _whyStopped = "Windows suspended the app. " + Describe();
        }

        // Windows can suspend the app for just a moment when it leaves the screen, before it notices that it is playing.
        // The web engine pauses the video then, and doesn't go on by itself.
        private async void OnResuming(object sender, object e)
        {
            await Dispatcher.RunAsync(CoreDispatcherPriority.High, async () =>
            {
                _awakeAt = DateTime.Now + Waking;
                await CheckAsync();
            });
        }

        /// <summary>The facts that tell why Windows may have stopped the app.</summary>
        private string Describe()
        {
            return string.Format("Left the screen at {0:T}, last seen playing at {1:T}, using {2} of {3} MB.",
                _leftAt, _lastSound, MemoryManager.AppMemoryUsage >> 20, MemoryManager.AppMemoryUsageLimit >> 20);
        }

        private void KeepRecord(string text)
        {
            if (text == null && _recordedAt == DateTime.MinValue) return; // there is none
            _recordedAt = text == null ? DateTime.MinValue : DateTime.Now;
            ApplicationData.Current.LocalSettings.Values[RecordName] = text;
        }

        private void ShowStopped(string details)
        {
            ShowNotice("The sound stopped while the app was in the background.", details);
        }

        private void ShowNotice(string text, string details)
        {
            NoticeText.Text = text;
            NoticeDetails.Text = details;
            Notice.Visibility = Visibility.Visible;
        }

        private void OnCloseNotice(object sender, RoutedEventArgs e)
        {
            Notice.Visibility = Visibility.Collapsed;
        }

        /// <summary>Passes a button of the lock screen, the volume panel or a headset on to the page.</summary>
        private async void OnButtonPressed(SystemMediaTransportControlsButton button)
        {
            await Dispatcher.RunAsync(CoreDispatcherPriority.Normal, async () =>
            {
                _soundWanted = button != SystemMediaTransportControlsButton.Pause;
                if (_soundWanted)
                {
                    // Being awake comes first, or Windows may stop the app before the page has reacted.
                    _lastSound = DateTime.Now;
                    _awakeAt = DateTime.Now + Waking;
                    _background.Hold();
                }
                await RunAsync("wprPress('" + button + "')");
                await CheckAsync();
            });
        }

        /// <summary>Leaves the sound to whatever Windows has silenced the app for.</summary>
        private async void OnInterrupted()
        {
            await Dispatcher.RunAsync(CoreDispatcherPriority.Normal, async () =>
            {
                if (_leftAt != null && DateTime.Now < _awakeAt)
                {
                    // Not for anything else. The app has only just been woken up.
                    _background.Hold();
                    return;
                }
                _soundWanted = false;
                _whyStopped = null;
                await RunAsync("wprPress('Pause')");
                await CheckAsync();
            });
        }

        private void KeepScreenOn(bool on)
        {
            if (on == _screenStaysOn) return;
            _screenStaysOn = on;
            if (on) _screenRequest.RequestActive();
            else _screenRequest.RequestRelease();
        }

        private void OnTryAgain(object sender, RoutedEventArgs e)
        {
            Open(_retry);
        }

        private void ShowWaiting()
        {
            Cover.Visibility = Visibility.Visible;
            Ring.IsActive = true;
            Problem.Visibility = Visibility.Collapsed;
        }

        /// <param name="isComplete">False if there may be nothing to see yet. The ring goes on then.</param>
        private void ShowPage(bool isComplete = true)
        {
            Cover.Visibility = Visibility.Collapsed;
            Ring.IsActive = !isComplete;
            Problem.Visibility = Visibility.Collapsed;
            _shownAt = DateTime.Now;
        }

        private void ShowProblem(string text, string details, Uri retry)
        {
            _retry = retry;
            Ring.IsActive = false;
            ProblemText.Text = text;
            ProblemDetails.Text = details;
            Problem.Visibility = Visibility.Visible;
        }

        /// <summary>Runs a script in the page. The answer is empty if the page is on its way out or the script fails.</summary>
        private async Task<string> RunAsync(string script)
        {
            try
            {
                return await Browser.InvokeScriptAsync("eval", new[] { script });
            }
            catch (Exception)
            {
                return "";
            }
        }
    }
}
