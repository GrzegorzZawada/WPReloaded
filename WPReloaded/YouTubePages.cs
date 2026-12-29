using System;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.System.UserProfile;
using Windows.Web.Http;
using Windows.Web.Http.Filters;

namespace WPReloaded
{
    /// <summary>
    /// Gets YouTube's pages in a form the phone's web engine can run.
    ///
    /// YouTube turns Windows phones away: whatever page they ask for, it sends them to a small "browser is out of
    /// date" page whose address names the page they wanted. It still serves a full version for old iPhones, though,
    /// and the phone's engine can run that one once a few gaps are filled. So this class fetches the wanted page as
    /// an old iPhone would and puts the app's fixes in front of YouTube's own scripts. The app then writes the
    /// result into the small page, where it runs with YouTube's own address and cookies.
    /// </summary>
    public sealed class YouTubePages
    {
        /// <summary>The newest iPhone that YouTube still sends code an old engine can read.</summary>
        public const string BrowserName = "Mozilla/5.0 (iPhone; CPU iPhone OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1";

        public static readonly Uri Home = new Uri("https://m.youtube.com/");

        // What brings YouTube's player on the pages of videos. speed.js can do that in far less time. If it can't, this stays as it was.
        private static readonly Regex PlayerScript = new Regex("<script src=\"(/s/player/[^\"']+/base\\.js)\"");
        private const string FasterPlayer = "<script>window.wprPlayer && wprPlayer('$1') || document.write('<script src=\"$1\"><\\/script>')</script><script type=\"text/plain\"";

        /// <summary>Script that defines wprShow(address, html), which turns the current page into another one.</summary>
        public const string ShowScript =
            "window.wprShow = function (address, html) {" +
            " var page = document;" + // opening the document ends this script's own access to it, unless it is held here
            " history.replaceState(null, '', address);" +
            " page.open('text/html', 'replace');" +
            " page.write(html);" +
            " page.close(); };";

        // Goes between the app's scripts and the page's own. An error that has been noted by then is the app's.
        private const string EndOfFixes = "<script>window.wprFailed = window.wprErrors ? wprErrors() : 'app.js';</script>";

        // Whole names only. The app has no address bar to tell a visitor that a site just looks like one of these.
        private static readonly Regex OwnSites = new Regex(@"^((.+\.)?(youtube|google)\.com|youtu\.be|accounts\.google\.(com?\.)?[a-z]{2})$");

        private readonly HttpClient _client;
        private readonly string _fixes;

        /// <param name="filter">Sends the requests. In the app it shares its cookies with the web view.</param>
        /// <param name="scripts">The app's own scripts, run in this order before the page's.</param>
        /// <param name="style">The app's additions to the page's look.</param>
        public YouTubePages(IHttpFilter filter, string[] scripts, string style)
        {
            _client = new HttpClient(filter);
            // Every script gets an element of its own, because an error ends the whole element it happens in.
            _fixes = string.Concat(scripts.Select(s => "<script>" + s + "</script>")) + EndOfFixes + "<style>" + style + "</style>";
        }

        /// <summary>True for the small page YouTube shows to browsers it doesn't support.</summary>
        public static bool IsSmallPage(Uri address)
        {
            return address != null && address.Host == Home.Host && address.AbsolutePath == "/supported_browsers";
        }

        /// <summary>The page the visitor wanted, which is not the one YouTube gave when it turned the phone away.</summary>
        public static Uri WantedPage(Uri address)
        {
            if (!IsSmallPage(address)) return address;
            if (address.Query.Length < 2) return Home; // the decoder below can't take an empty one

            // YouTube puts the page into next_url but leaves its later parameters outside: ?next_url=(...v=1)&t=30
            var parameters = new WwwFormUrlDecoder(address.Query).ToList();
            var next = parameters.FirstOrDefault(p => p.Name == "next_url");
            Uri wanted;
            if (next == null || !Uri.TryCreate(next.Value, UriKind.Absolute, out wanted) || !IsYouTubePage(wanted) || IsSmallPage(wanted)) return Home;
            var rest = string.Join("&", parameters.Where(p => p != next).Select(p => Uri.EscapeDataString(p.Name) + "=" + Uri.EscapeDataString(p.Value)));
            if (rest.Length == 0) return wanted;
            return new Uri(next.Value + (wanted.Query.Length > 1 ? "&" : "?") + rest);
        }

        /// <summary>True for addresses of YouTube's mobile site.</summary>
        public static bool IsYouTubePage(Uri address)
        {
            return address.Scheme == "https" && address.Host == Home.Host;
        }

        /// <summary>True for addresses that ask for the version of YouTube made for computers.</summary>
        public static bool IsDesktopSite(Uri address)
        {
            return address.Host == "www.youtube.com" && Regex.IsMatch(address.Query, @"[?&]app=desktop(&|$)");
        }

        /// <summary>True for what the app shows itself: YouTube, and Google's sites, which signing in leads through.</summary>
        public static bool BelongsHere(Uri address)
        {
            return OwnSites.IsMatch(address.Host) && !IsWayOut(address);
        }

        /// <summary>
        /// The address behind a link to another site. YouTube's links lead there by way of YouTube, which would first
        /// ask a browser that didn't show the link itself whether the visitor really wants to leave.
        /// </summary>
        public static Uri Destination(Uri address)
        {
            if (!IsWayOut(address) || address.Query.Length < 2) return address;
            var target = new WwwFormUrlDecoder(address.Query).FirstOrDefault(p => p.Name == "q");
            Uri destination;
            return target != null && Uri.TryCreate(target.Value, UriKind.Absolute, out destination) && destination.Scheme.StartsWith("http") ? destination : address;
        }

        private static bool IsWayOut(Uri address)
        {
            return address.Host == "www.youtube.com" && address.AbsolutePath == "/redirect";
        }

        /// <summary>
        /// The address at which the small page stands in for the wanted one. YouTube doesn't turn the phone away from
        /// every page, so the app goes to the small one straight away.
        /// </summary>
        public static Uri SmallPage(Uri wanted)
        {
            return new Uri(Home, "supported_browsers?next_url=" + Uri.EscapeDataString(wanted.AbsoluteUri));
        }

        public async Task<YouTubePage> GetAsync(Uri address)
        {
            using (var request = new HttpRequestMessage(HttpMethod.Get, address))
            {
                request.Headers.TryAppendWithoutValidation("User-Agent", BrowserName);
                request.Headers.TryAppendWithoutValidation("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
                request.Headers.TryAppendWithoutValidation("Accept-Language", string.Join(",", GlobalizationPreferences.Languages));
                using (var response = await _client.SendRequestAsync(request))
                {
                    var html = await response.Content.ReadAsStringAsync();
                    return new YouTubePage(response.RequestMessage.RequestUri, AddFixes(html));
                }
            }
        }

        private string AddFixes(string html)
        {
            html = PlayerScript.Replace(html, FasterPlayer);
            var head = html.IndexOf("<head", StringComparison.OrdinalIgnoreCase);
            var end = head < 0 ? -1 : html.IndexOf('>', head);
            var fixes = _fixes.Replace("%COPY%", Guid.NewGuid().ToString("N"));
            return end < 0 ? fixes + html : html.Insert(end + 1, fixes);
        }
    }

    public sealed class YouTubePage
    {
        public YouTubePage(Uri address, string html)
        {
            Address = address;
            Html = html;
        }

        /// <summary>Where the page really came from, after any redirects.</summary>
        public Uri Address { get; }

        public string Html { get; }
    }
}
