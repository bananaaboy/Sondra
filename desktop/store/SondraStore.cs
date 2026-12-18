// SondraStore.exe: the Microsoft Store's purchase API for the Store build of Sondra, nothing else.
//
// Sondra stays free, open source and without ads; the only thing sold is a donation. Donations are the app's
// add-ons in Partner Center of the kind „Developer-managed consumable“ (ProductKind "UnmanagedConsumable"): the
// helper lists them, buys one and reports it fulfilled at once, so the same amount can be given again.
//
// Electron cannot speak WinRT, so the main process runs this program (desktop/storeDonate.mjs) and reads one
// line of JSON from it. It is compiled at build time with the C# compiler of the .NET Framework that every
// Windows 10 and 11 has (scripts/build-desktop.mjs), and it ships inside the MSIX package — no code is fetched.
// It only works with the package's identity, which a process started by the packaged app inherits.
//
// C# 5: the Framework's csc knows nothing newer (no $"", no ?., no nameof).
//
//   SondraStore.exe products            → {"ok":true,"products":[{"id","title","description","price"}]}
//   SondraStore.exe buy <id> <hwnd>     → {"ok":true,"status":"done"|"cancelled"} or {"ok":false,"reason",…}
//   SondraStore.exe probe [<file>]      → whether there is a package identity and the Store answers (CI)

using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using Windows.Services.Store;

[ComImport]
[Guid("3E68D4BD-7135-4D10-8018-9FB6D9F33FA1")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IInitializeWithWindow
{
    void Initialize(IntPtr hwnd);
}

static class SondraStore
{
    static readonly string[] Kinds = new[] { "UnmanagedConsumable" };

    static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        string answer;
        try
        {
            answer = Run(args).GetAwaiter().GetResult();
        }
        catch (Exception error)
        {
            answer = Fail("exception", error);
        }
        if (args.Length >= 2 && args[0] == "probe")
        {
            File.WriteAllText(args[1], answer, new UTF8Encoding(false));
        }
        Console.WriteLine(answer);
        return 0;
    }

    static async Task<string> Run(string[] args)
    {
        string command = args.Length > 0 ? args[0] : "";
        if (command == "products") return await Products();
        if (command == "buy" && args.Length >= 3) return await Buy(args[1], args[2]);
        if (command == "probe") return await Probe();
        return "{\"ok\":false,\"reason\":\"usage\"}";
    }

    static async Task<string> Products()
    {
        StoreContext context = StoreContext.GetForCurrentUser();
        StoreProductQueryResult result = await context.GetAssociatedStoreProductsAsync(Kinds);
        if (result.ExtendedError != null) return Fail("store", result.ExtendedError);
        StringBuilder list = new StringBuilder();
        foreach (KeyValuePair<string, StoreProduct> entry in result.Products)
        {
            StoreProduct product = entry.Value;
            if (list.Length > 0) list.Append(',');
            list.Append("{\"id\":").Append(Quote(product.StoreId))
                .Append(",\"title\":").Append(Quote(product.Title))
                .Append(",\"description\":").Append(Quote(product.Description))
                .Append(",\"price\":").Append(Quote(product.Price != null ? product.Price.FormattedPrice : ""))
                .Append('}');
        }
        return "{\"ok\":true,\"products\":[" + list.ToString() + "]}";
    }

    static async Task<string> Buy(string storeId, string hwnd)
    {
        StoreContext context = StoreContext.GetForCurrentUser();
        // The purchase dialog belongs to Sondra's window: without an owner a desktop program gets no dialog at all.
        ((IInitializeWithWindow)(object)context).Initialize(new IntPtr(long.Parse(hwnd)));
        StorePurchaseResult purchase = await context.RequestPurchaseAsync(storeId);
        if (purchase.Status == StorePurchaseStatus.AlreadyPurchased)
        {
            // An earlier donation that was never reported fulfilled (Sondra closed in between): fulfil it, then this one.
            await context.ReportConsumableFulfillmentAsync(storeId, 1, Guid.NewGuid());
            purchase = await context.RequestPurchaseAsync(storeId);
        }
        switch (purchase.Status)
        {
            case StorePurchaseStatus.Succeeded:
                StoreConsumableResult fulfilled = await context.ReportConsumableFulfillmentAsync(storeId, 1, Guid.NewGuid());
                bool done = fulfilled.Status == StoreConsumableStatus.Succeeded;
                return "{\"ok\":true,\"status\":\"done\",\"fulfilled\":" + (done ? "true" : "false") + "}";
            case StorePurchaseStatus.NotPurchased:
                return "{\"ok\":true,\"status\":\"cancelled\"}";
            case StorePurchaseStatus.NetworkError:
                return Fail("network", purchase.ExtendedError);
            case StorePurchaseStatus.ServerError:
                return Fail("server", purchase.ExtendedError);
            default:
                return Fail("store", purchase.ExtendedError);
        }
    }

    static async Task<string> Probe()
    {
        string family;
        try
        {
            family = Windows.ApplicationModel.Package.Current.Id.FamilyName;
        }
        catch (Exception)
        {
            return "{\"ok\":true,\"identity\":false}";
        }
        StoreContext context = StoreContext.GetForCurrentUser();
        StoreProductQueryResult result = await context.GetAssociatedStoreProductsAsync(Kinds);
        string error = result.ExtendedError != null ? Hex(result.ExtendedError.HResult) : "";
        return "{\"ok\":true,\"identity\":true,\"family\":" + Quote(family) + ",\"products\":" + result.Products.Count +
            ",\"error\":" + Quote(error) + "}";
    }

    static string Fail(string reason, Exception error)
    {
        string detail = error != null ? Hex(error.HResult) + " " + error.Message : "";
        return "{\"ok\":false,\"reason\":" + Quote(reason) + ",\"detail\":" + Quote(detail.Trim()) + "}";
    }

    static string Hex(int value)
    {
        return "0x" + value.ToString("X8");
    }

    static string Quote(string text)
    {
        StringBuilder quoted = new StringBuilder("\"");
        foreach (char c in text ?? "")
        {
            if (c == '"') quoted.Append("\\\"");
            else if (c == '\\') quoted.Append("\\\\");
            else if (c < ' ') quoted.Append("\\u").Append(((int)c).ToString("x4"));
            else quoted.Append(c);
        }
        return quoted.Append('"').ToString();
    }
}
