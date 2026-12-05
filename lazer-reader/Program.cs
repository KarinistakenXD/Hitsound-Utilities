using System.Text.Json;
using Realms;

if (args.Length != 3 || !int.TryParse(args[1], out int beatmapId) || beatmapId <= 0
    || !int.TryParse(args[2], out int setId) || setId <= 0 || !File.Exists(args[0]))
{
    Console.Error.WriteLine("Expected a Realm snapshot and two submitted beatmap IDs.");
    return 1;
}

try
{
    // The caller owns a disposable database snapshot. Dynamic queries avoid a schema migration.
    using var realm = Realm.GetInstance(new RealmConfiguration(args[0])
    {
        IsDynamic = true,
        IsReadOnly = true,
    });
    var sets = realm.DynamicApi.All("BeatmapSet").Filter("OnlineID == $0 AND DeletePending == false", setId);
    var matches = sets.AsEnumerable().SelectMany(set => set.DynamicApi.GetList<IRealmObjectBase>("Beatmaps")
        .Where(beatmap => beatmap.DynamicApi.Get<long>("OnlineID") == beatmapId)
        .Select(beatmap => (Set: set, Beatmap: beatmap))).Take(2).ToArray();
    if (matches.Length != 1)
    {
        Console.Error.WriteLine(matches.Length == 0
            ? "This submitted difficulty was not found in the selected osu!lazer library."
            : "Several local copies match this difficulty. Open the copy you want using lazer’s Edit externally and Mapsets.");
        return 2;
    }

    var (match, reference) = matches[0];
    var difficultyHashes = match.DynamicApi.GetList<IRealmObjectBase>("Beatmaps")
        .Select(beatmap => beatmap.DynamicApi.Get<string>("Hash")).ToArray();
    var files = match.DynamicApi.GetList<IRealmObjectBase>("Files").Select(usage => new
    {
        name = usage.DynamicApi.Get<string>("Filename"),
        hash = usage.DynamicApi.Get<IRealmObjectBase>("File").DynamicApi.Get<string>("Hash"),
    }).ToArray();
    Console.WriteLine(JsonSerializer.Serialize(new
    {
        referenceHash = reference.DynamicApi.Get<string>("Hash"),
        difficultyHashes,
        files,
    }));
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine($"Could not read the osu!lazer catalog. {error.Message}");
    return 3;
}
