// A place for somebody of your own on the map. Nobody lives here by default.
// Replace this file to add one; it must not import anything that Node lacks,
// because settings.js is also run there. What the map asks of a companion:
//   options: { groups, defaults }       more settings, as in settings.js
//   start(map, kit, cx)                 one per map; kit has the drawing tools
//     .open                             its window is showing: no tour starts
//     .next, .tick(now, cx)             when to look again; true to draw again
//     .counted(space, info, cx)         a repository has been read
//     .obey(command, cx)                true if the command was for it
//     .look()                           before drawing: it may move the camera
//     .beside(world, id, x, y)          optional: next to a roadside tavern
//     .draw(world, now)                 on the land
//     .card(width, height)              over the map; null for nothing
//     .close()                          the map is going away
export const companion = null;
