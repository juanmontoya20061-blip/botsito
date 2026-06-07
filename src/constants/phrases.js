// ============================================================
// FRASES Y TEMPLATES — pools usados por el narrador, el juez y stickers
// Sin closures: solo data estática.
// ============================================================

const NARRATOR_TEMPLATES = {
  message: [
    `📖 *[NARRADOR ANIME]* En otro capítulo miserable y sin sentido, @{sender} abrió la boca y soltó: "{text}". El grupo entero sintió vergüenza ajena.`,
    `📖 *[NARRADOR]* @{sender} vomitó su estupidez al chat: "{text}". Otra prueba de que la humanidad está en decadencia total.`,
    `📖 *[NARRADOR ANIME]* @{sender} dijo: "{text}". El sistema ya no siente lástima, solo desprecio puro por esta basura.`,
    `📖 *[NARRADOR ANIME]* El arco de fracaso de @{sender} continúa. Esta vez con la brillante mierda: "{text}".`,
    `📖 *[NARRADOR ANIME]* @{sender} contaminó el chat con: "{text}". El nivel de segunda mano cringe alcanzó niveles peligrosos.`,
    `📖 *[NARRADOR]* @{sender} dijo: "{text}". Otra marca en el historial de "por qué coño sigues vivo".`,
    `📖 *[NARRADOR ANIME]* El aborto malparido @{sender} apareció soltando: "{text}". Hasta las putas de la esquina se niegan a chupársela a esta basura.`,
    `📖 *[NARRADOR]* @{sender} vomitó su mierda: "{text}". Este maricón es tan asqueroso que solo los perros le lamen el culo por lástima.`,
    `📖 *[NARRADOR ANIME]* El virgen de mierda @{sender} dijo: "{text}". Su mamá se arrepiente todos los días de no haberse metido un hierro cuando lo llevaba.`,
    `📖 *[NARRADOR]* Con cara de cornudo que mama verga de caballo, @{sender} soltó: "{text}". Nadie lo quiere ni pa' cogérselo a la fuerza.`,
    `📖 *[NARRADOR ANIME]* @{sender} abrió su asquerosa boca y largó: "{text}". Este hijo de puta es tan inútil que ni las putas callejeras le dan bola.`,
    `📖 *[NARRADOR]* El desecho humano @{sender} contaminó el chat con: "{text}". Merece que lo amarren y dejen que los perros lo usen de puta.`,
    `📖 *[NARRADOR ANIME]* Nuevo capítulo del perdedor que se deja coger por animales: @{sender} dijo "{text}". Su vida no vale ni la leche que se traga.`,
    `📖 *[NARRADOR ANIME]* El cornudo zoofílico @{sender} escribió: "{text}". Su mamá es puta y él es el resultado de una mamada mal hecha.`,
    `📖 *[NARRADOR]* @{sender} dijo: "{text}". Si tuviera un poco de vergüenza ya se habría dejado violar por un burro pa' acabar de una vez.`,
    `📖 *[NARRADOR ANIME]* @{sender} vomitó su basura: "{text}". Este maricón es tan feo y inútil que hasta las gallinas salen corriendo cuando lo ven.`,
    `📖 *[NARRADOR]* Con la verga chiquita y olor a mierda, @{sender} soltó: "{text}". Merece que lo filmen cogiendo con un cerdo y lo suban pa' que todo el mundo se ría.`,
    `📖 *[NARRADOR ANIME]* El fracaso con patas @{sender} dijo: "{text}". Su existencia es tan triste que uno quiere mearle en la cara mientras duerme.`,
    `📖 *[NARRADOR]* @{sender} contaminó todo con: "{text}". Este hijo de la gran puta debería estar en un zoológico siendo la puta de los monos.`,
    `📖 *[NARRADOR ANIME]* Capítulo de "humíllame que me gusta": @{sender} soltó "{text}". Nadie lo va a extrañar cuando lo encuentren muerto con la verga dentro de un animal.`,
    `📖 *[NARRADOR]* @{sender} habló: "{text}". Basura tan grande que hasta su propia mamá le desea la muerte todos los días.`,
    `📖 *[NARRADOR ANIME]* El hijo de mil putas @{sender} llegó babeando: "{text}". Hasta los mendigos le tienen asco y no lo dejan dormir en la calle.`,
    `📖 *[NARRADOR]* @{sender} soltó su porquería: "{text}". Este enfermo merece que lo aten a un poste y dejen que los perros callejeros lo violen toda la noche.`,
    `📖 *[NARRADOR ANIME]* El come mierda de mamá @{sender} dijo: "{text}". Su puta madre se arrepiente de haber parido a este gusano asqueroso.`,
    `📖 *[NARRADOR]* Con cara de violador de gallinas, @{sender} escupió: "{text}". Nadie lo coge ni aunque le paguen, solo los animales lo aguantan.`,
    `📖 *[NARRADOR ANIME]* @{sender} abrió su boca de alcantarilla y largó: "{text}". Este maricón huele a semen seco y mierda de cerdo.`,
    `📖 *[NARRADOR]* El puto fracasado @{sender} contaminó el chat con: "{text}". Merece que lo filmen mientras un caballo le destroza el culo.`,
    `📖 *[NARRADOR ANIME]* Nuevo capítulo del que mama verga de burro: @{sender} dijo "{text}". Su vida solo sirve para que la gente se limpie los zapatos en él.`,
    `📖 *[NARRADOR]* @{sender} vomitó: "{text}". Este cabrón es tan repulsivo que uno quiere cortarle la lengua y dársela de comer a las ratas.`,
    `📖 *[NARRADOR ANIME]* El degenerado con verga podrida @{sender} escribió: "{text}". Su mamá es una puta barata y él es el premio de consolación.`,
    `📖 *[NARRADOR]* @{sender} dijo: "{text}". Este hijo de perra merece que lo dejen en un bosque para que los jabalíes lo usen de puta.`,
    `📖 *[NARRADOR ANIME]* @{sender} soltó su veneno: "{text}". Tan inútil que ni las putas más baratas le abren las piernas, solo los cerdos lo aceptan.`,
    `📖 *[NARRADOR]* Con olor a culo sin limpiar, @{sender} lanzó: "{text}". Merece que le metan un tubo por el culo y le echen agua hirviendo.`,
    `📖 *[NARRADOR ANIME]* El trapo sucio @{sender} dijo: "{text}". Su existencia es tan baja que uno quiere verlo ahogándose en un charco de semen viejo.`,
    `📖 *[NARRADOR]* @{sender} contaminó todo con: "{text}". Este maricón debería vivir dentro de un gallinero chupando huevos y siendo montado.`,
    `📖 *[NARRADOR ANIME]* Capítulo del que se deja coger por todo: @{sender} soltó "{text}". Nadie llorará cuando lo encuentren reventado por un animal.`,
    `📖 *[NARRADOR]* @{sender} habló como el asco que es: "{text}". Su puta madre debió haberlo tirado por el inodoro apenas nació.`,
    `📖 *[NARRADOR ANIME]* El pedazo de carne podrida @{sender} dijo: "{text}". Merece que le saquen los ojos mientras lo violan unos vagabundos sin piedad.`,
  ],

  command: [
    `📖 *[NARRADOR ANIME]* @{sender} invocó .{cmd} en un acto de pura desesperación y mediocridad. Patético.`,
    `📖 *[NARRADOR]* Con la gracia de un imbécil, @{sender} activó .{cmd}. El sistema ya está harto de esta gente.`,
    `📖 *[NARRADOR ANIME]* @{sender} usó .{cmd} porque claramente su vida es tan vacía que necesita esto para sentir algo.`,
    `📖 *[NARRADOR]* @{sender} ejecutó .{cmd}. Otro error estúpido en la larga lista de cagadas que llama "vida".`,
    `📖 *[NARRADOR ANIME]* En un movimiento tan predecible como triste, @{sender} activó .{cmd}. La tragedia avanza.`,
    `📖 *[NARRADOR]* @{sender} recurrió a .{cmd}. Qué ser más miserable y previsible, joder.`,
    `📖 *[NARRADOR ANIME]* .{cmd} fue invocado por @{sender}. El bot siente náuseas existenciales cada vez que pasa esto.`,
  ],
  join: [
    `📖 *[NARRADOR ANIME]* Otra alma condenada entró al infierno: @{sender}. El sistema ya le tiene preparada la fosa.`,
    `📖 *[NARRADOR]* @{sender} se unió al grupo. Otro inútil más destinado a ser una decepción ambulante.`,
    `📖 *[NARRADOR ANIME]* Bienvenido al circo de los perdedores, @{sender}. Que empiece tu humillación pública.`,
    `📖 *[NARRADOR]* @{sender} entró al chat. El bot lo mira sabiendo que va a terminar odiándolo como a los demás.`,
    `📖 *[NARRADOR ANIME]* Nuevo parásito se unió: @{sender}. El grupo sigue recolectando escoria humana.`,
  ],
  leave: [
    `📖 *[NARRADOR ANIME]* @{sender} huyó del grupo como la rata cobarde que es. Buen viaje, hijo de puta.`,
    `📖 *[NARRADOR]* @{sender} abandonó el chat. Nadie lo va a extrañar. El grupo ganó calidad al perderlo.`,
    `📖 *[NARRADOR ANIME]* En un final tan lamentable como esperado, @{sender} desapareció. Otro débil que no aguantó.`,
    `📖 *[NARRADOR]* @{sender} se largó. Probablemente a seguir siendo una mierda en otro grupo.`,
    `📖 *[NARRADOR ANIME]* @{sender} hizo su salida dramática. El bot se ríe mientras el grupo sigue pudriéndose sin él.`,
    `📖 *[NARRADOR]* @{sender} abandonó el grupo. Algunos lo llaman cobardía, el bot lo llama "mejor así".`,
  ],
}

const JUDGE_COMMENTS = {
  message: [
    `⚖️ *[JUEZ]* El tribunal revisó el mensaje de @{sender}. Veredicto: mediocre, pero seguimos tolerando tu existencia.`,
    `⚖️ *[JUEZ]* @{sender} dijo: "{text}". El juez decreta: una pérdida de tiempo bastante decente.`,
    `⚖️ *[JUEZ]* Tras analizar el mensaje de @{sender}, el tribunal concluye: patético pero entretenido. Proceda.`,
    `⚖️ *[JUEZ]* @{sender} compareció con: "{text}". Veredicto: ni tan mierda, ni tan brillante. Neutral.`,
    `⚖️ *[JUEZ]* El tribunal nota que @{sender} sigue intentando ser relevante. Qué lindo... y qué inútil.`,
    `⚖️ *[JUEZ]* Mensaje de @{sender} evaluado. Resultado: el karma está tomando nota de tus malas decisiones.`,
    `⚖️ *[JUEZ]* @{sender} habló. El juez escuchó. Conclusión: la decepción humana sigue en niveles estables.`,
    `⚖️ *[JUEZ]* El tribunal analiza el aporte de @{sender}. Veredicto: esto no salva tu vida de mierda, pero entretiene.`,
    `⚖️ *[JUEZ]* @{sender} decidió contribuir. El sistema lo registra con resignación profunda.`,
    `⚖️ *[JUEZ]* Mensaje recibido. El juez sentencia: "Otro día más viendo cómo se autodestruyen lentamente."`,
    `⚖️ *[JUEZ]* @{sender} dijo: "{text}". El tribunal considera esto... aceptable para tus estándares.`,
    `⚖️ *[JUEZ]* El juez evaluó tu mensaje, @{sender}. Resultado: podrías haberlo hecho peor, felicidades.`,
    `⚖️ *[JUEZ]* @{sender} habló. Veredicto del tribunal: ruido existencial aprobado por lástima.`,
    `⚖️ *[JUEZ]* Mensaje de @{sender} analizado. El grupo sobrevive... por ahora.`,
    `⚖️ *[JUEZ]* @{sender} intentó ser gracioso. El tribunal lo permite, pero con segunda mano de vergüenza ajena.`
  ],
  command: [
    `⚖️ *[JUEZ]* @{sender} usó .{cmd}. El tribunal lo permite... aunque cuestiona tus decisiones de vida.`,
    `⚖️ *[JUEZ]* Comando .{cmd} ejecutado por @{sender}. Aprobado con evidente aburrimiento.`,
    `⚖️ *[JUEZ]* @{sender} invocó .{cmd}. El juez observa en silencio y suspira profundamente.`,
    `⚖️ *[JUEZ]* Uso de .{cmd} detectado. El tribunal concede permiso con resignación.`,
    `⚖️ *[JUEZ]* .{cmd} activado por @{sender}. Veredicto: innecesario, como la mayoría de tus acciones.`,
    `⚖️ *[JUEZ]* @{sender} recurrió a .{cmd}. Otro intento de llamar la atención, qué sorpresa.`,
    `⚖️ *[JUEZ]* Comando .{cmd} usado por @{sender}. El juez lo aprueba... por esta vez, hijueputa.`,
    `⚖️ *[JUEZ]* @{sender} ejecutó .{cmd}. El tribunal lo tolera, pero está perdiendo la paciencia.`,
    `⚖️ *[JUEZ]* Uso de .{cmd} registrado. El sistema empieza a sentir lástima por ti.`,
    `⚖️ *[JUEZ]* @{sender} usó .{cmd}. Aprobado con una mezcla de desprecio y diversión.`,
    `⚖️ *[JUEZ]* Comando .{cmd} activado. El juez decreta: sigues siendo predecible.`,
    `⚖️ *[JUEZ]* @{sender} invocó .{cmd}. El tribunal lo permite, pero con ganas de banearte.`,
    `⚖️ *[JUEZ]* .{cmd} ejecutado. Veredicto: patético pero consistente con tu personalidad.`,
    `⚖️ *[JUEZ]* @{sender} usó un comando. El juez lo aprueba... aunque preferiría no hacerlo.`
  ],
}

const BOT_STICKER_PHRASES = [
  'El sistema te observa 😏',
  'Dato curioso: nadie lo pidió 🔥',
  'El bot lo sabe todo 😌',
  'Energía cuestionable 👀',
  'Approved by Botsito 😏',
  'El caos está bajo control\n...más o menos 🫣',
  'Error 404:\nInocencia no encontrada 😭',
  'Bot de servicio\nhumor incluido 🔥',
  'Sistema activo\nneurona suspendida 😌',
  'Esta vibra\nno estaba en el contrato 👀',
]

module.exports = {
  NARRATOR_TEMPLATES,
  JUDGE_COMMENTS,
  BOT_STICKER_PHRASES,
}
