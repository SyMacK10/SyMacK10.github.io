/** A number that every vertex carries where its colour's transparency would be. Babylon drops it, so it takes a way of its own. */
export const MARK = {
  vertex: {
    CUSTOM_VERTEX_DEFINITIONS: 'varying float vMark;\n',
    CUSTOM_VERTEX_MAIN_END: 'vMark=color.a;\n',
  },
  /** For the top of a fragment shader. */
  fragment: 'varying float vMark;\n',
};
