"""Which window gets captured: WindowPicker on fake window lists (no real windows, no screen)."""

from __future__ import annotations

from squire_engine.detect import WindowPicker, watched

GAME = "TFTClient-Win64-Shipping.exe"


def win(hwnd, process=GAME, title="TFT", cls="UnrealWindow", w=1920, h=1080, visible=True, minimized=False, order=10, cloaked=False):
    return {
        "hwnd": hwnd,
        "pid": order,
        "process": process,
        "processOrder": order,
        "title": title,
        "className": cls,
        "visible": visible,
        "cloaked": cloaked,
        "minimized": minimized,
        "owned": False,
        "client": {"x": 0, "y": 0, "width": 0 if minimized else w, "height": 0 if minimized else h},
        "frame": {"x": 0, "y": 0, "width": w, "height": h},
        "monitor": {"x": 0, "y": 0, "width": 1920, "height": 1080},
        "fillsMonitor": True,
    }


LOBBY = win(100, title="TFT")
HELPER = win(101, title="", cls="HelperWindow", w=1, h=1, visible=False)
MATCH = win(200, title="TFT (Match)")


def picks(picker, windows):
    w, reason = picker.pick(windows)
    return (w["hwnd"] if w else None), reason


def test_nothing_running():
    assert picks(WindowPicker(), []) == (None, "no TFT window")


def test_lobby_only():
    p = WindowPicker()
    for _ in range(3):
        assert picks(p, [LOBBY, HELPER])[0] == 100


def test_lobby_then_match_appears_switches_at_once():
    """The match window takes over as soon as it shows up: on its loading screen, before any HUD."""
    p = WindowPicker()
    assert picks(p, [LOBBY])[0] == 100
    hwnd, reason = picks(p, [MATCH, LOBBY])
    assert hwnd == 200 and reason == "the newest of the TFT windows"
    # It stays picked while both are open, whatever their Z-order or sizes.
    assert picks(p, [LOBBY, MATCH])[0] == 200
    assert picks(p, [win(100, w=2560, h=1440), win(200, w=1280, h=720)])[0] == 200


def test_match_closes_back_to_lobby():
    p = WindowPicker()
    picks(p, [LOBBY])
    assert picks(p, [MATCH, LOBBY])[0] == 200
    assert picks(p, [LOBBY]) == (100, "the only TFT window")
    # The next match opens a new window: it takes over again.
    assert picks(p, [win(300), LOBBY])[0] == 300


def test_match_in_its_own_process():
    p = WindowPicker()
    picks(p, [LOBBY])
    assert picks(p, [LOBBY, win(200, process="TFTClient-Win64-Shipping.exe", order=50)])[0] == 200


def test_minimised_match_keeps_the_pick():
    """Alt-tabbed out of the match: capture pauses on it rather than reading the lobby."""
    p = WindowPicker()
    picks(p, [LOBBY])
    picks(p, [MATCH, LOBBY])
    w, _ = p.pick([LOBBY, win(200, minimized=True)])
    assert w["hwnd"] == 200 and w["minimized"]


def test_both_open_at_start():
    """Both windows were already open when the engine started: the later process wins, then size."""
    p = WindowPicker()
    hwnd, reason = picks(p, [win(100, order=5), win(200, order=9)])
    assert hwnd == 200 and reason.startswith("TFT windows opened together")
    assert picks(WindowPicker(), [win(100, w=1280, h=720), win(200, w=1920, h=1080)])[0] == 200


def test_similar_names_never_win():
    """Our own app, a TFTP server, the Riot Client and hidden or tiny windows are never captured."""
    p = WindowPicker()
    picks(p, [LOBBY])
    others = [
        win(300, process="TFT Squire.exe", title="TFT Squire", cls="Chrome_WidgetWin_1"),
        win(301, process="tftpd64.exe", title="Tftpd64 by Ph. Jounin", cls="#32770"),
        win(302, process="Riot Client.exe", title="Riot Client", cls="RCLIENT"),
        win(303, process="LeagueClientUx.exe", title="League of Legends", cls="RCLIENT"),
        win(304, title="TFT", visible=False),
        win(305, title="TFT", cloaked=True),
        win(306, title="TFT", w=120, h=40),
    ]
    assert picks(p, [*others, LOBBY])[0] == 100


def test_launcher_only_without_game_window():
    p = WindowPicker()
    launcher = win(50, process="TFTClient.exe", title="TFT", w=800, h=450)
    assert picks(p, [launcher])[0] == 50
    # The game's window wins even though the launcher's was there first and the game's is older.
    assert picks(p, [launcher, LOBBY])[0] == 100
    assert picks(p, [win(51, process="TFTClient.exe", w=800, h=450), LOBBY])[0] == 100


def test_watched_processes():
    assert watched("TFTClient-Win64-Shipping.exe") and watched("TFTClient.exe")
    assert watched("Riot Client.exe") and watched("RiotClientServices.exe") and watched("LeagueClientUx.exe")
    assert not watched("TFT Squire.exe") and not watched("squire-engine.exe")
    assert not watched("chrome.exe") and not watched("explorer.exe")
