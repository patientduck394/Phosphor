/* Omicron editor, part 2: the shell. One set of panels for both workspaces: the contents of the category bar, toolbox and middle area change with Design / Logic. */
const tbtn = (id, icon, title, cls) => '<button class="tb ' + (cls || '') + '" id="' + id + '" title="' + title + '" aria-label="' + title + '">' + ic(icon) + '</button>';
app.className = 'omi'; app.dataset.mode = 'design';
app.innerHTML =
  '<header id="top">' +
    '<a class="brand" href="../" title="Back to Omicron"><span class="logo">' + '<svg viewBox="0 0 24 24"><path class="hn" d="M5 19.5 12.8 11.7"/><path class="hd" d="M21.3 9.8 17.8 13.3 10.7 6.2 14.2 2.7Z"/></svg>' + '</span><b>Omicron</b></a><em class="beta">BETA</em>' +
    '<button class="pill file" id="filebtn" aria-haspopup="menu">File' + ic('chevD') + '</button>' +
    '<div class="grp">' + tbtn('new', 'file', 'New project') + tbtn('open', 'folder', 'Open a project file') + tbtn('save', 'save', 'Save a project file') + '</div>' +
    '<div class="grp">' + tbtn('undo', 'undo', 'Undo (Ctrl+Z)') + tbtn('redo', 'redo', 'Redo (Ctrl+Shift+Z)') + '</div>' +
    '<input id="pname" class="pname" value="My app" spellcheck="false" maxlength="40" aria-label="Project name">' +
    '<div class="sp"></div>' +
    '<div id="modes" class="seg" role="tablist"><button data-m="design" class="on" role="tab">' + ic('design') + 'Design</button><button data-m="logic" role="tab">' + ic('logic') + 'Logic</button></div>' +
    '<div class="sp"></div>' +
    '<div class="grp"><button class="tb run" id="test" title="Test the app (fills the window)" aria-label="Test">' + ic('play') + '<span>Test</span></button></div>' +
    tbtn('viewbtn', 'gear', 'Settings and layout', 'round') + tbtn('helpbtn', 'help', 'Help', 'round') +
  '</header>' +
  '<div id="main">' +
    '<nav id="cats" aria-label="Categories"></nav>' +
    '<aside id="toolbox" class="panel"><h2 id="tbtitle">Components</h2><label class="search">' + ic('search') + '<input id="q" placeholder="Search components..." autocomplete="off"></label><div id="tbody"></div></aside>' +
    '<div class="split" id="sp1" title="Drag to resize, double click to hide"></div>' +
    '<section id="ws" class="panel">' +
      '<div id="wsDesign" class="wsp">' +
        '<div id="dview"><div id="dpan"><div id="swrap"><div id="stage"><div id="screen" class="design"></div><div id="ov"></div></div></div></div></div>' +
        '<div id="zbar" class="floatbar">' + tbtn('zout', 'zoomout', 'Zoom out') + tbtn('zin', 'zoomin', 'Zoom in') + '<span id="zoomv">100%</span>' + tbtn('fitb', 'fit', 'Fit to window') + tbtn('snapb', 'magnet', 'Snap to guides') + '</div>' +
        '<div id="dinfo"></div>' +
      '</div>' +
      '<div id="wsLogic" class="wsp" hidden>' +
        '<div id="codebar"><div class="who" id="who"></div><div class="sp"></div>' + tbtn('bzout', 'minus', 'Smaller') + '<span id="bzoomv">100%</span>' + tbtn('bzin', 'plus', 'Bigger') + '</div>' +
        '<div id="canvas"><div id="canvas-in"></div><div class="empty" id="empty">Drag blocks here from the left. Blocks snap onto each other, and you can click a stack to run it in the preview!</div></div>' +
        '<div id="mini"><div class="mh"><b>Preview</b><span id="mst">Not running</span><i class="sp"></i>' + tbtn('mflag', 'play', 'Run the app here') + tbtn('mstop', 'stop', 'Stop') + tbtn('mtog', 'chevD', 'Show or hide the preview') + '</div><div id="mstage"><div id="mscreen"></div><div id="mtoast"></div></div></div>' +
      '</div>' +
    '</section>' +
    '<div class="split" id="sp2" title="Drag to resize, double click to hide"></div>' +
    '<aside id="right" class="panel"><div id="tabs" role="tablist"><button data-t="explorer" class="on" role="tab">' + ic('explorer') + 'Explorer</button><button data-t="props" role="tab">' + ic('props') + 'Properties</button></div><div id="pane"></div></aside>' +
  '</div>' +
  '<div id="testmode" hidden><div id="tbar"><b>Test mode</b><span id="tsize"></span><span class="sp"></span><span id="tnote">Resize the window to see how your app adapts</span><button class="tb run stopt" id="tstop" title="Close test mode (Esc)">' + ic('stop') + '<span>Close</span></button></div><div id="troot"></div></div>' +
  '<div id="toast"></div><input type="file" id="file" accept=".json,.omiapp,application/json" hidden>';
