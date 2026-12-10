/** The software tier: the browser draws WebGL on the CPU (context.ts sets this before the world is built). Every
 *  draw call, triangle and covered pixel then costs CPU time, so world code draws far less: a short draw distance,
 *  the building kit only very near, fewer cars and people drawn. Game logic is the same. */
export const soft = { on: false };
