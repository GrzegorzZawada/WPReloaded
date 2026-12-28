using System;
using System.Threading.Tasks;
using Windows.Graphics.Display;
using Windows.Storage;
using Windows.System;
using Windows.System.Display;
using Windows.UI.Core;
using Windows.UI.ViewManagement;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;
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

        private readonly DispatcherTimer _check = new DispatcherTimer { Interval = TimeSpan.FromSeconds(10) };
        private readonly DisplayRequest _screenRequest = new DisplayRequest();
        private bool _screenStaysOn;

        private YouTubePages _pages;
        private bool _arrived; // whether the page being loaded has come
        private DateTime _shownAt;
        private Uri _retry; // what "Try again" opens

        public MainPage()
        {
            InitializeComponent();
            SystemNavigationManager.GetForCurrentView().BackRequested += OnBackRequested;
            _check.Tick += OnCheck;
        }

        protected override async void OnNavigatedTo(NavigationEventArgs e)
        {
            var script = await ReadSiteFileAsync("phone.js") + "\n" + await ReadSiteFileAsync("styles.js");
            _pages = new YouTubePages(new HttpBaseProtocolFilter { AllowUI = false }, script, await ReadSiteFileAsync("phone.css"));
            Open(YouTubePages.Home);
            _check.Start();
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
        }

        private async void OnDomContentLoaded(WebView sender, WebViewDOMContentLoadedEventArgs args)
        {
            _arrived = true;
            if (args.Uri != null && YouTubePages.IsYouTubePage(args.Uri))
            {
                var fixes = await RunAsync("String(window.wprFixes)");
                if (fixes != "new" && YouTubePages.IsSmallPage(args.Uri))
                {
                    ShowWaiting();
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
        }

        /// <summary>Gets the page that the small one stands in for, and puts it in its place.</summary>
        private async Task ReplaceAsync(Uri smallPage)
        {
            var address = YouTubePages.WantedPage(smallPage);
            YouTubePage page;
            try
            {
                page = await _pages.GetAsync(address);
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
                ShowPage();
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

        /// <summary>Keeps the screen on while a video plays, and notices when YouTube doesn't start.</summary>
        private async void OnCheck(object sender, object e)
        {
            var state = await RunAsync("window.wprState ? wprState() : ''");
            KeepScreenOn(state == "playing");

            if (Cover.Visibility == Visibility.Visible) return;
            if (state != "loading") Problem.Visibility = Visibility.Collapsed;
            else if (DateTime.Now - _shownAt > Patience) ShowProblem(NotStarting, await RunAsync("wprErrors()"), Browser.Source);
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

        private void ShowPage()
        {
            Cover.Visibility = Visibility.Collapsed;
            Ring.IsActive = false;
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
