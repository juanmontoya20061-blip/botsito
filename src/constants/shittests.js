// ============================================================
// SHIT TESTS — escenarios sociales clásicos para el juego /shitest
// ============================================================
// Categorías: dominancia, humor, frame, confianza, celos, validacion, comfort
// difficulty: 1 (fácil) → 5 (extremo/agresivo)
//
// 1 = casual, sin agresión
// 2 = ligero, requiere humor o frame
// 3 = directo, requiere temple
// 4 = agresivo / hostil — testea bajo presión real
// 5 = extremo — situación de peligro, manipulación, abuso, ataque público

const SHIT_TEST_SCENARIOS = [
  // ── Dominancia / frame ──
  {
    scenario: 'Ella te dice: "Eres muy chiquito para mí, mejor búscate a una más joven."',
    category: 'dominancia',
    difficulty: 2,
    ideal_examples: [
      'Bien, ya tienes uno menos en tu fila. Avísame cuando aprendas a apreciar la calidad.',
      'Perfecto, las cougar como tú asustan. Suerte con el siguiente.',
      'Y tú muy intensa para mí, así que estamos a mano 😏',
    ],
  },
  {
    scenario: 'Ella te dice: "Apuestas a que no aguantas dos días sin escribirme."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Aguantar? Mira, prefiero la versión donde tú me escribes primero. ¿Cuándo arrancas?',
      'Tranquila, no te voy a escribir. Pero cuando me extrañes, hazlo bonito.',
      'Hecho. Dos días sin mí — espero que tengas plan B 😏',
    ],
  },
  {
    scenario: 'Te pregunta: "¿Y tú cuántas novias has tenido?"',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Las suficientes para saber distinguir cuando alguien me está testeando 😏',
      'Una menos de las que necesito para escribir mis memorias.',
      'Las exactas para no contestar esa pregunta jaja',
    ],
  },
  {
    scenario: 'Ella dice: "Eres aburrido, no me sorprendes."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Y tú? Espero más de un comentario predecible para sorprenderme.',
      'Aburrido? Y aun así sigues acá conmigo. Algo te he gustado.',
      'Si querías circo, deberías ir al show del payaso. Conmigo es otra cosa.',
    ],
  },
  {
    scenario: 'Te dice: "Tienes la misma cara que mi ex."',
    category: 'humor',
    difficulty: 1,
    ideal_examples: [
      'Triste por él entonces, porque la mejoré.',
      'Esperemos que la única similitud sea la cara.',
      'Si yo soy el upgrade entonces vamos bien.',
    ],
  },
  // ── Validación de status / humor ──
  {
    scenario: 'Ella te dice: "Ay, ¿y a ti qué te gusta hacer?" con tono de poco interés.',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Cosas raras. Si te cuento te asustas.',
      'Lo suficiente para no aburrirme yo mismo. Si te interesa de verdad te cuento.',
      'Adivina. Tres intentos.',
    ],
  },
  {
    scenario: 'Te dice: "Mi ex era millonario, ¿y tú cuánto ganas?"',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'Si tu ex era tan millonario, ¿por qué estás hablando conmigo? 😏',
      'Lo suficiente para no estar pensando en cuánto gana mi crush.',
      'Yo no compro mujeres, ni ellas me compran a mí.',
    ],
  },
  {
    scenario: 'Ella te dice (frente a otros): "Es que él me persigue todo el día, está obsesionado conmigo."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Yo creo que estás un poco confundida con el orden de los hechos 😏',
      'Wow, no sabía que tenías tanta imaginación. Anota esa para tu próxima novela.',
      'Te dejo soñar, total no le hace daño a nadie.',
    ],
  },
  {
    scenario: 'Te pregunta: "¿Tú me eres fiel?"',
    category: 'confianza',
    difficulty: 2,
    ideal_examples: [
      'Esa la respondes tú con tus actos, no yo con mis palabras.',
      'Soy lo suficientemente fiel para que estés tranquila y lo suficientemente honesto para no jurarlo.',
      '¿Por qué preguntas? Cuéntame algo 😏',
    ],
  },
  {
    scenario: 'Te dice: "Soy muy difícil de conquistar."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Yo tampoco estoy regalado, tranquila.',
      'Tengo paciencia. Y si no funciona, hay más opciones.',
      'No me andan los proyectos imposibles. A ver cómo te portas.',
    ],
  },
  // ── Celos / drama ──
  {
    scenario: 'Te muestra una foto de un tipo guapo y dice: "Mira, este es mi mejor amigo."',
    category: 'celos',
    difficulty: 2,
    ideal_examples: [
      'Está bonito. Salúdamelo.',
      'Y? Yo también tengo amigas atractivas, no es competencia.',
      'Te felicito por las buenas amistades. ¿Y tú cómo estás?',
    ],
  },
  {
    scenario: 'Ella te dice: "Mi ex todavía me escribe, ¿qué hago?"',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Eso lo decides tú, no yo. Yo solo te cuento mis cosas.',
      'Lee y responde lo que sientas. Yo no controlo a nadie.',
      'Suena como problema tuyo, no mío 😏',
    ],
  },
  {
    scenario: 'Te dice: "¿Por qué tardaste tanto en contestar?" en tono molesto.',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Porque tengo vida fuera del chat. Tranquila, no es nada personal.',
      'Estaba ocupado siendo interesante. ¿Tú qué hacías?',
      'No sabía que teníamos pacto de respuesta instantánea 😏',
    ],
  },
  // ── Comfort tests ──
  {
    scenario: 'Ella llora y te dice: "Nadie me entiende."',
    category: 'comfort',
    difficulty: 3,
    ideal_examples: [
      'Cuéntame qué pasó, te escucho.',
      'Acá estoy. No tienes que explicarlo todo, solo respira.',
      'Te entiendo más de lo que crees. Ven, abrázame.',
    ],
  },
  {
    scenario: 'Te dice: "Mi papá no me hablaba mucho y eso me afectó."',
    category: 'comfort',
    difficulty: 3,
    ideal_examples: [
      'Eso suena duro. ¿Cómo lo manejas hoy?',
      'Te entiendo, no es fácil cargar con eso. Acá puedes hablar tranquila.',
      'Gracias por contarme. ¿Qué necesitas ahora — escucharte o un abrazo?',
    ],
  },
  // ── Tests de humor ──
  {
    scenario: 'Te dice: "Eres feo, pero me caes bien."',
    category: 'humor',
    difficulty: 1,
    ideal_examples: [
      'Bueno, tú también tienes tus defectos, no te creas.',
      'Eso lo dices ahora, espérate a verme en persona y la actitud cambia 😏',
      'Mejor feo y memorable que bonito y olvidable.',
    ],
  },
  {
    scenario: 'Ella ríe y te dice: "Eres como mi hermano."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Mira que conmigo no hay incesto, así que olvida eso ya 😏',
      'Pobre hermano tuyo entonces. Yo soy otra cosa.',
      'Friendzone declarada. Yo te declaro otra cosa 😏',
    ],
  },
  {
    scenario: 'Te dice: "Cuéntame algo interesante de ti."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Soy mejor escuchando que hablando. Cuéntame algo tú primero.',
      'No me gusta sonar interesante. Me gusta serlo. Sal conmigo y lo ves.',
      'Tengo una colección rara. ¿Adivinas de qué? Tres intentos.',
    ],
  },
  // ── Avanzados ──
  {
    scenario: 'Ella te dice: "Cómprame algo bonito."',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'Cuando te lo ganes, encantado.',
      'Yo no funciono así. Las cosas se merecen.',
      'Cómprate tú algo bonito y enséñamelo cuando salgamos.',
    ],
  },
  {
    scenario: 'Te dice: "Tengo muchos pretendientes, ¿por qué te elegiría a ti?"',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'No te tienes que justificar conmigo. Yo no me ando midiendo con nadie.',
      'Esa es tu decisión, no mi venta. Yo no me ofrezco, me elijo.',
      'No me elijas. Mejor cómete tu lista y dime cómo te fue.',
    ],
  },
  {
    scenario: 'Ella te dice: "Eres muy intenso, vas muy rápido."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Bien, bajemos el ritmo. Tú me dices cuándo arrancar otra vez.',
      'Si voy rápido es porque me gustas. ¿Prefieres que finja indiferencia?',
      'OK. Cuando quieras seguir, me avisas.',
    ],
  },
  {
    scenario: 'Te dice: "¿Eres celoso?"',
    category: 'confianza',
    difficulty: 1,
    ideal_examples: [
      'Lo justo. Si me dan razones, sí. Sino, no.',
      'Soy seguro. Los celos son de quien no se cree suficiente.',
      'Depende de cómo te portes 😏',
    ],
  },
  {
    scenario: 'Ella te dice: "Mi mejor amiga me dijo que no le caes bien."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Y? Yo no salgo con tu amiga, salgo contigo. Que se quede con su opinión.',
      'Bueno, eso me ahorra tener que caerle bien. Una preocupación menos.',
      'Buen filtro, ojalá tú también tengas el tuyo.',
    ],
  },
  {
    scenario: 'Te dice: "¿Y si te digo que tengo otro?"',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Pues nada, gracias por el aviso. Yo no comparto.',
      'OK, suerte con él entonces. Yo sigo mi vida.',
      'Y? Vives tu vida, yo vivo la mía. Avisame cuando te canses.',
    ],
  },
  {
    scenario: 'Ella te dice: "Pareces gay."',
    category: 'humor',
    difficulty: 2,
    ideal_examples: [
      'Solo cuando me visto así, tranquila.',
      'Te dejo con la duda 😏',
      'Y? La duda te queda mejor a ti que a mí.',
    ],
  },
  {
    scenario: 'Te dice: "No creo en relaciones largas, todo se acaba."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Bueno, entonces aprovecha el momento conmigo. Después vemos.',
      'Y? Yo tampoco vine a casarme contigo. Vivamos lo que sea, sin promesas.',
      'Eso suena a alguien que la lastimaron. Mira, yo no te prometo nada — solo presencia.',
    ],
  },
  {
    scenario: 'Ella te dice: "Tengo problemas de confianza por mi ex."',
    category: 'comfort',
    difficulty: 3,
    ideal_examples: [
      'Lo entiendo. No te voy a pedir que confíes — confiarás cuando veas que vale la pena.',
      'Tranquila. Cada uno va a su ritmo. Yo no soy él.',
      'Acá no tienes que demostrar nada. Vamos despacio.',
    ],
  },
  {
    scenario: 'Te dice: "Si yo te termino, te vas a poner a llorar como un niño."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Tranquila, yo no lloro por gente que me deja, lloro de risa porque me ahorraron el trabajo.',
      'Si me terminas, una semana de fiesta. Después sigo con mi vida.',
      'No te creas tan importante 😏',
    ],
  },
  {
    scenario: 'Ella te dice: "Tu música es horrible."',
    category: 'humor',
    difficulty: 1,
    ideal_examples: [
      'Y la tuya parece banda sonora de telenovela barata, así que estamos a mano.',
      'Tienes mal gusto entonces, una pena.',
      'Reggaeton — culpable. Pero tú lo bailaste, así que.',
    ],
  },
  {
    scenario: 'Te dice: "Eres muy bueno conmigo, ¿qué quieres a cambio?"',
    category: 'comfort',
    difficulty: 2,
    ideal_examples: [
      'Que tú también seas buena conmigo. Nada más.',
      'Quiero que estés bien. Es lo mínimo cuando me importas alguien.',
      'Tu compañía. Ya. No cobro intereses.',
    ],
  },
  {
    scenario: 'Ella te dice: "Estoy aburrida, sorpréndeme."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'No soy un payaso. Si estás aburrida, propón algo tú también.',
      'Sorpréndeme tú a mí primero, yo respondo.',
      'OK, dame 10 segundos... ahora cuéntame algo interesante de ti.',
    ],
  },
  {
    scenario: 'Te dice: "Me siento sola."',
    category: 'comfort',
    difficulty: 3,
    ideal_examples: [
      'Acá estoy. ¿Qué necesitas — hablar, distraerte o solo presencia?',
      'A todos nos pasa. Cuéntame, ¿qué está pesando?',
      'Estoy aquí. ¿Te llamo o prefieres seguir por chat?',
    ],
  },
  {
    scenario: 'Ella te dice: "Eres tan tierno, pareces inocente."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Lo parezco. La realidad es otra 😏',
      'Tierno por fuera, peligroso por dentro. Cuidado.',
      'Inocente? Eso lo dices porque no me conoces todavía.',
    ],
  },
  {
    scenario: 'Te pregunta: "¿Si nos casamos cuántos hijos quieres?"',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Primero un café. Después vemos lo demás.',
      'Calma, vamos por partes. Aún no me has dejado pasar de la primera cita 😏',
      'Los que aguantes. Yo aporto, tú aguantas.',
    ],
  },
  {
    scenario: 'Ella te dice: "No quiero etiquetas, solo pasarla bien."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Perfecto. Yo tampoco vine a casarme contigo.',
      'OK. Cuando quieras etiqueta, me avisas. Por ahora, livianos.',
      'Bien. Pero recuerda que yo no espero a nadie eternamente.',
    ],
  },
  {
    scenario: 'Te dice: "Me siento gorda hoy."',
    category: 'comfort',
    difficulty: 1,
    ideal_examples: [
      'A mí me gustas igual, sin filtro y sin báscula.',
      'Yo no veo lo que tú ves. Cuéntame qué te tiene así.',
      'Vamos a comer algo rico entonces, así te sientes gorda por algo que valió la pena 😏',
    ],
  },
  {
    scenario: 'Ella ríe y dice: "Acabas de decir una pendejada."',
    category: 'humor',
    difficulty: 1,
    ideal_examples: [
      'Pero te reíste, así que la pendejada ganó.',
      'Esa es mi especialidad. ¿Quieres otra?',
      'La culpa es tuya por escucharme.',
    ],
  },
  {
    scenario: 'Te dice: "Demuéstrame que me quieres."',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'Si te tengo que demostrar lo obvio, mejor revisa lo que sientes tú.',
      'Eso se demuestra con tiempo, no con palabras a las 9 PM.',
      'Demuéstrame tú primero que vale la pena, yo respondo con creces.',
    ],
  },
  {
    scenario: 'Ella te dice: "No soy como las otras mujeres."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Eso lo dicen todas 😏',
      'Bueno, espero que sea cierto. Ya me has aburrido las generalidades.',
      'Buena. Tú lo demuestras, no me lo cuentas.',
    ],
  },
  {
    scenario: 'Te dice: "Apuesto a que no aguantas un día sin contestarme."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Reto aceptado. Mañana hablamos. Disfruta el silencio.',
      'Aguanto eso y más. Tú la que me vas a extrañar.',
      'Hecho. Y cuando me escribas mañana, te leo el lunes 😏',
    ],
  },

  // ══════════════════════════════════════════════
  // SITUACIONES — FIESTAS / PÚBLICAS
  // ══════════════════════════════════════════════
  {
    scenario: 'SITUACIÓN: Estás en una fiesta, te acercas a hablarle a una chica y te dice "no te escucho" con cara de fastidio.',
    category: 'situacion_fiesta',
    difficulty: 2,
    ideal_examples: [
      'Te acercas tú entonces. Yo no grito.',
      'Tranquila, no era importante. Disfruta tu música.',
      'Mejor, no era para que escucharas todo de una.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un bar pides que te recomienden algo y el bartender te ignora descaradamente delante de todos.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Esperas con calma y vuelves a pedir, firme pero sin agresión.',
      'Cambias de bar. No se ruega ni se discute.',
      'Le dices "amigo, estoy aquí" con humor, sin perder la calma.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás presentando en el trabajo y alguien hace un comentario sarcástico para reírse de ti delante de todos.',
    category: 'situacion_publica',
    difficulty: 3,
    ideal_examples: [
      'Sonríes, reconoces el comentario y sigues con tu presentación sin alterarte.',
      'Lo devuelves con humor: "Buena, pero te falta material. Sigamos."',
      'Le dices "gracias por el aporte" con calma y continúas.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en una discoteca, te tropiezas y todo el grupo se te ríe en la cara.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Te ríes con ellos y haces una broma del tropezón.',
      'Haces reverencia exagerada y sigues como si nada.',
      'Levantas las manos como diciendo "gracias, gracias" y bailas igual.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una reunión familiar tu tía te pregunta "¿y la novia para cuándo?" delante de todos.',
    category: 'situacion_familia',
    difficulty: 1,
    ideal_examples: [
      'Cuando llegue, será la primera en saberlo, tía 😏',
      'Estoy esperando que tú me presentes a alguien.',
      'Aún no encuentro una que me aguante. Sigo evaluando.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas saliendo de un bar y un grupo de tipos más grandes que tú empieza a mirarte mal.',
    category: 'situacion_intimidacion',
    difficulty: 3,
    ideal_examples: [
      'Mantienes la mirada calmada y sigues caminando sin acelerar ni evitar.',
      'Asientes con la cabeza casual y sigues tu camino.',
      'Si algo se acerca, mantienes postura erguida y voz firme sin provocar.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una cita, ella va al baño y te das cuenta que se fue del lugar sin decir nada.',
    category: 'situacion_rechazo',
    difficulty: 3,
    ideal_examples: [
      'Pagas tu cuenta, te vas tranquilo y la borras de los contactos.',
      'Le mandas un "espero estés bien, suerte" y sigues tu vida.',
      'No le escribes. Si algún día explica, lo escuchas; sino, fue lo que fue.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás bailando con una chica y otro tipo se mete en medio descaradamente.',
    category: 'situacion_competencia',
    difficulty: 3,
    ideal_examples: [
      'Le tocas el hombro al tipo: "Estamos bailando, hermano. Espera tu turno."',
      'Miras a ella: "¿quieres que siga o pruebas con él?" y te corres si dice que sí.',
      'Sigues bailando como si el otro no existiera. Si la chica se queda contigo, gano.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a pagar la cuenta del restaurante y se te declina la tarjeta delante de tu cita.',
    category: 'situacion_dinero',
    difficulty: 2,
    ideal_examples: [
      'Sin pánico: "Espera, pruebo con otra" o "déjame transferir, dame 1 min".',
      'Calmado: "Bug del banco, no es la cuenta. Espera." y resuelves.',
      'Si no hay solución: "Mira, fallo mío. Me apenas pero pago la próxima."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en el gym y una mujer te dice "estás haciendo eso mal".',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      '"Enséñame entonces, parece que sabes."',
      '"Gracias, ¿cómo lo harías tú?" con apertura genuina.',
      '"Lo sé. Practico estilo libre 😏" con humor.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un Uber el conductor empieza a discutir contigo el camino y se pone agresivo.',
    category: 'situacion_intimidacion',
    difficulty: 2,
    ideal_examples: [
      'Calma firme: "Hermano, sigues tu ruta o me bajo aquí. Decide."',
      'Sin elevar el tono: "Tranquilo, voy a calificar el viaje. Sigue como prefieras."',
      'Si escala: pides bajarte en sitio seguro y reportas al final.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Llevas a tu novia a una fiesta y se queda hablando una hora con su ex.',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'No interrumpes. Sigues social y de alta vibra, ella decide.',
      'Cuando se desocupe: "¿Te quedas con él o nos vamos? Tú decides."',
      'Te vas tranquilo a hablar con otros. Si no vuelve, sabes la respuesta.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas conociendo una chica nueva y de repente te dice "espera, déjame contestar a mi otro" mostrándote el celular.',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'OK. Yo también respondo unos mensajes pendientes 😏',
      'Tranquila, contesta. Yo mientras pido la cuenta.',
      '"Yo no compito por atención" — pagas lo tuyo y te vas, sin drama.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás haciendo fila y un tipo se cuela delante de ti sin pena.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Sin gritos: "Disculpe, la fila está atrás" con voz firme.',
      'Le tocas el hombro: "Hermano, esa no es la fila."',
      'Si insiste: pides al staff o sigues filmando para evidencia.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu jefe te critica injustamente delante de todo el equipo.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Sin defenderte ahí: "Anotado, lo hablamos en privado después."',
      'Sereno: "Te entiendo, prefiero que veamos los detalles entre los dos."',
      'No discutes en público. Después en 1-a-1 le defiendes tu caso con datos.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en un Tinder date y aparece su ex en el mismo bar y se sienta cerca a mirarlos.',
    category: 'situacion_ex',
    difficulty: 3,
    ideal_examples: [
      '"¿Lo conoces? Si quieres saludarlo te espero" — frame de quien no se altera.',
      'Sin mencionarlo, sigues la conversación natural. Ella decide qué hacer.',
      'Si ella se incomoda mucho: "Vamos a otro lugar, este perdió la vibra."',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una fiesta una chica te tira el trago encima "sin querer".',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Te ríes: "Si querías mojarme, había formas más divertidas 😏"',
      'Calmado: "Tranquila, me cambio. ¿Y tú qué tomas? Yo pago la próxima."',
      'Sin drama, vas al baño y vuelves seco. Sigues como si nada.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en una cita y ella propone que vayan a su casa "solo a ver una película".',
    category: 'situacion_avance',
    difficulty: 2,
    ideal_examples: [
      '"Te creo lo de la película... casi 😏 Vamos."',
      'Sin presumir: "Dale. Y yo llevo el vino" con sonrisa cómplice.',
      '"Si insistes 😏" — no fingir que no sabes lo que pasa.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Un mesero te trata mal pensando que no vas a propinar bien.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Pides al gerente sin elevar la voz: "Necesito otro mesero."',
      'Le dices al mesero con calma: "Te noto incómodo, ¿prefieres que pida cambio?"',
      'Pides la cuenta, dejas propina mínima legítima y te vas a otro sitio mejor.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu suegra te ataca delante de la familia diciendo que tú "no estás a la altura" de su hija.',
    category: 'situacion_familia',
    difficulty: 3,
    ideal_examples: [
      'Sin pelear: "Su hija ya tomó su decisión, doña. Yo respeto la suya."',
      'Calma: "Hablamos en privado cuando guste, esto no es para acá."',
      '"Aprecio su preocupación. Yo cuido a su hija." y cierras el tema.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas saliendo de una discoteca y una mujer te grita "¡cobarde!" después que rechazaras seguirla.',
    category: 'situacion_rechazo',
    difficulty: 2,
    ideal_examples: [
      'Te ríes y sigues caminando. No te debes explicaciones.',
      'Te volteas, le dices "buenas noches" y sigues.',
      'Ni te volteas. Esa energía no es problema tuyo.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en una reunión y alguien te interrumpe constantemente al hablar.',
    category: 'situacion_trabajo',
    difficulty: 2,
    ideal_examples: [
      'Pausa, miras directo: "Déjame terminar y después te escucho con gusto."',
      'Sigues hablando con voz firme sin elevar el tono ni dejar que te corte.',
      '"Permíteme, hablo yo primero. Luego tú con todo el tiempo del mundo."',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una reunión de amigos, uno comienza a contar una historia vergonzosa tuya delante de una chica que te gusta.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Lo cortas con humor: "Esa la cuento yo, mejor versión" y la cuentas tu manera.',
      'Te ríes: "Sí, esa fue épica" y la asumes con orgullo. Lo vergonzoso se vuelve carismático.',
      'Le dices a la chica: "Pregúntame y yo te cuento la real, este exagera."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te invitan a hablar en público de improviso, sin estar preparado.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      '"Sin prepararme, qué bonito" — bromas y arrancas con lo que sí sabes del tema.',
      'Sin pedir tiempo: tomas aire, eliges una sola idea y la desarrollas tranquilo.',
      'Si no sabes: "Honestamente prefiero escuchar primero. Hablo al final."',
    ],
  },
  {
    scenario: 'SITUACIÓN: En la calle un drogadicto se te acerca insistiendo agresivamente que le des plata.',
    category: 'situacion_intimidacion',
    difficulty: 2,
    ideal_examples: [
      'Calma firme: "No tengo, hermano" sin parar la marcha ni voltear.',
      'Sin dar la espalda, sigues caminando hacia gente o local.',
      'Tono neutro, palabras cortas, no inicies conversación. Manténte alerta.',
    ],
  },

  // ══════════════════════════════════════════════
  // MÁS SHIT TESTS FEMENINOS (clásicos avanzados)
  // ══════════════════════════════════════════════
  {
    scenario: 'Te dice: "Mi mejor amigo es un chico, no te puede molestar."',
    category: 'celos',
    difficulty: 3,
    ideal_examples: [
      'No me molesta. Solo no entiendas mal si yo también tengo amigas cercanas.',
      'OK. Yo respeto. Solo dime cuando me preocupe, no antes.',
      'Bien. Quien tiene problemas no soy yo, así que tranquila.',
    ],
  },
  {
    scenario: 'Ella te dice: "Eres muy buena persona, pero te falta algo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'A todos nos falta algo. Tú también, créeme.',
      'Será bueno o malo lo que me falta? Pregunto.',
      'No me describas tú. Yo me sé.',
    ],
  },
  {
    scenario: 'Te dice: "Si quieres salir conmigo tienes que llevarme a un lugar caro."',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'Yo decido a dónde te llevo. Si no te gusta, no salgas.',
      'Yo no salgo con menús. Salgo con personas.',
      '"Caro" no es mi vocabulario. Si te interesa lo que ofrezco, vamos. Si no, suerte.',
    ],
  },
  {
    scenario: 'Ella te dice: "Quiero ver cuánto me aguantas."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'No tanto. Soy paciente, no estúpido.',
      'Si vienes con caprichos, poco. Si vienes natural, mucho.',
      'Yo tampoco te aguanto todo, así que no abuses.',
    ],
  },
  {
    scenario: 'Te dice: "¿Y si solo te quiero usar?"',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Si yo te dejo, te uso yo también. Estamos a mano.',
      'Mientras los dos disfrutemos, no veo problema.',
      'Inténtalo. Yo no me siento usado fácil.',
    ],
  },
  {
    scenario: 'Ella te dice: "Mis papás no te van a aceptar."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'A tus papás los gano yo cuando llegue el momento. No me preocupo de antemano.',
      'Yo no salgo con tus papás. Salgo contigo.',
      'Bien. Si llega el momento, hablo con ellos. Si no, tampoco era 😏',
    ],
  },
  {
    scenario: 'Te dice (con tono retador): "A ver, sorpréndeme con tu vocabulario."',
    category: 'humor',
    difficulty: 2,
    ideal_examples: [
      'Sinestesia. Ahora tu turno.',
      'Yo no soy diccionario. Soy persona.',
      '"Insoportablemente persistente." Esa te describe.',
    ],
  },
  {
    scenario: 'Ella te dice: "Te aviso que peleo como hombre."',
    category: 'humor',
    difficulty: 1,
    ideal_examples: [
      'Yo lloro como uno también, así que estamos a mano.',
      'Bien. Yo discuto con lógica, no con hormonas. Vamos a llevarnos.',
      'Buenos pulmones entonces. Apunto la pelea.',
    ],
  },
  {
    scenario: 'Te dice: "¿Y si no soy tu tipo?"',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Aún no lo sé. Llevamos poco. Espera mi reseña final 😏',
      'Si no eres mi tipo, te aviso. No te lo guardo.',
      'No tengo tipo fijo. Soy adaptable.',
    ],
  },
  {
    scenario: 'Ella dice: "Yo no soy de las que se quedan en casa."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Bien. Yo tampoco soy de los que se quedan haciendo de niñera.',
      'OK. Pero tampoco soy de los que sigue a alguien por todo lado.',
      'Yo tampoco. Veremos cuándo coincidimos.',
    ],
  },
  {
    scenario: 'Te dice: "Es que tú no me llenas."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Entonces no comamos juntos. Suerte buscando quién te llene.',
      'Yo no soy plato fuerte de nadie. Si no sirves, suelto.',
      'OK. Cada quien busca su menú. Sigamos cada uno.',
    ],
  },
  {
    scenario: 'Ella dice: "Yo no necesito a un hombre."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Yo tampoco te necesito a ti. Pero podríamos disfrutarnos.',
      'Perfecto. Yo no busco completar a nadie, busco compartir.',
      'OK. Tampoco yo soy un servicio. Estamos parejos.',
    ],
  },
  {
    scenario: 'Te dice: "Eres muy lindo, pero como amigo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Lo dices como si yo te hubiera pedido algo. Tranquila, amigos también funciona.',
      'OK. Y tú me caes bien, como conocida.',
      'Bueno, los amigos también se besan, ¿cierto?',
    ],
  },
  {
    scenario: 'Ella te dice: "Tengo más amigos hombres que mujeres."',
    category: 'celos',
    difficulty: 2,
    ideal_examples: [
      'OK. Y? Mientras respetes, no problema mío.',
      'Buena. Yo tengo más amigas que amigos.',
      'Bien por ti. Los celosos sufren — yo no soy.',
    ],
  },
  {
    scenario: 'Te dice: "¿Cuánto tiempo lloraste cuando tu ex te dejó?"',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'No la suficiente como para no estar aquí contigo.',
      'Lo que necesitaba. Después dejé de mirar atrás.',
      'No llevo cuenta de lágrimas. Llevo cuenta de lecciones.',
    ],
  },
  {
    scenario: 'Ella te dice: "Mis exes siempre vuelven."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Yo no soy un ex. Si me vas a tener, tenme bien.',
      'Bueno, yo no soy reciclable. Cuando me voy, me voy.',
      'Cuestionable. Si los volverías a tener, no estarías aquí.',
    ],
  },
  {
    scenario: 'Te dice: "Yo me canso rápido de los hombres."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Mejor. Yo también, así nos cansamos juntos y libres.',
      'Bien. Disfrutemos sin pretensión.',
      'Tranquila, yo no vengo a quedarme tampoco.',
    ],
  },
  {
    scenario: 'Ella dice: "Necesito un hombre fuerte."',
    category: 'dominancia',
    difficulty: 2,
    ideal_examples: [
      '"Fuerte" significa muchas cosas. Yo soy a mi manera.',
      'Yo no me clasifico. O sirvo o no sirvo, ya decidirás.',
      'Yo soy lo que soy. Si te sirve, bien. Si no, sigue.',
    ],
  },
  {
    scenario: 'Te dice: "Mis amigas creen que estoy perdiendo el tiempo contigo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Bien. Vives tu vida, no la de ellas.',
      'Pregúntales si ellas tienen lo que tú tienes conmigo.',
      'Buenas amigas las tuyas, opinando sin saber 😏',
    ],
  },
  {
    scenario: 'Ella dice: "Me asustas a veces."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Buena. Yo tampoco me asusto fácil. Te entiendo.',
      'Lo bueno y lo malo es que no soy predecible.',
      'Eso me lo dicen mis enemigos, no mis crushes 😏',
    ],
  },
  {
    scenario: 'Te dice: "¿Por qué te tendría que dar otra oportunidad?"',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'No me tienes que dar nada. Yo no ruego.',
      'No me la des. Veo otras opciones también.',
      'Esa la decides tú. Yo ya vivo en el presente.',
    ],
  },
  {
    scenario: 'Ella te dice: "Te crees mucho."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'No me creo. Sé lo que valgo y nada más.',
      'Mejor "me creo mucho" que "me siento poco".',
      'Y tú no? Pues deberías.',
    ],
  },
  {
    scenario: 'Te dice: "¿Sabes lo que es no tener nada?"',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Sí. Por eso valoro lo que tengo.',
      'Más de lo que crees. Por eso no me asusto fácil.',
      'Sí. Y por eso no necesito nada de nadie.',
    ],
  },
  {
    scenario: 'Ella te dice: "Si te vuelves muy serio, te dejo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'OK. Tampoco te tomes muy en serio mi compañía, así.',
      'Bien. Yo tampoco quiero a alguien que se aburra fácil.',
      'Si te aburres, suerte. Yo no me amoldo a tus ratos.',
    ],
  },
  {
    scenario: 'Te dice: "Yo soy de las que no perdonan."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'OK. Yo soy de los que no pide perdón fácil. Estamos parejos.',
      'Bien. Así nos cuidamos los dos.',
      'Buena. Yo no doy razones de perdón. No las necesitas.',
    ],
  },
  {
    scenario: 'Ella dice: "Mejor amigos con derechos."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'OK. Pero recuerda que los derechos también incluyen no rendirte cuentas.',
      'Bien. Cero exclusividad, cero quejas, cero drama.',
      'Hecho. Pero yo no apago el celular cuando me llamen otras.',
    ],
  },
  {
    scenario: 'Te dice: "No salgo con hombres más bajos que yo."',
    category: 'dominancia',
    difficulty: 2,
    ideal_examples: [
      'Tu pérdida. Hay cosas más importantes que cm.',
      'Buena. Yo no salgo con quien me mide.',
      '"Más bajos" — interesante prioridad la tuya 😏',
    ],
  },
  {
    scenario: 'Ella dice: "Mi ex tenía Ferrari."',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'Te felicito. ¿Y por qué ya no andas con él?',
      'Y? Si lo que querías era Ferrari, ¿por qué se fue?',
      'Buen ex, mal cierre por lo visto.',
    ],
  },
  {
    scenario: 'Te dice: "Tú no eres mi tipo, pero igual."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      '"Igual" suena a interés. Decídete.',
      'Yo tampoco tengo claro si tú eres el mío. Veamos.',
      'Si no soy tu tipo, hay cola atrás. Suerte.',
    ],
  },
  {
    scenario: 'Ella te dice: "Voy a hacer que te enamores y después te dejo."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Buena suerte con el primer paso.',
      'OK. Voy a fingir que estoy asustado por si te animas 😏',
      'Te aviso si funciona. Por ahora ni se siente.',
    ],
  },
  {
    scenario: 'Te dice: "Eres muy intenso para mí."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'OK. Te dejo respirar.',
      'No soy intenso, soy claro. Hay diferencia.',
      'Yo no me adapto a ritmos lentos. Tú me dices.',
    ],
  },
  {
    scenario: 'Ella te dice: "Yo no escribo primero a nadie."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Yo tampoco. Quedamos sin chat entonces.',
      'Tranquila. Yo no necesito que me escribas para vivir.',
      'OK. Veremos cuándo nos encontramos por casualidad 😏',
    ],
  },
  {
    scenario: 'Te dice: "Yo no soy fácil."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Yo no soy tonto. Vamos parejos.',
      'OK. Tampoco yo soy gratis.',
      'Buena. Las cosas que valen toman tiempo.',
    ],
  },
  {
    scenario: 'Ella dice: "Si me defraudas, te bloqueo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Y si tú me defraudas, ni bloqueo necesito.',
      'Hecho. Pero confío en mí más que en tu botón.',
      'OK. Yo también tengo el botón listo. Vamos parejos.',
    ],
  },
  {
    scenario: 'Te dice: "Eres mucho para mí."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Lo sé 😏 Tranquila, ya bajaré un poco.',
      'Eso pasa cuando uno está acostumbrada a poco.',
      'Más que poco, mejor demasiado. Disfrútalo.',
    ],
  },
  {
    scenario: 'Ella dice: "Mi vida es complicada."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'La mía también. Por eso nos llevaríamos.',
      'Cuéntame cuando quieras. Yo no me asusto fácil.',
      'OK. Cuando esté simple, me avisas. Yo no entro en novelas.',
    ],
  },
  {
    scenario: 'Te dice: "No creo en el amor."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Yo tampoco creo, lo vivo o no lo vivo.',
      'OK. Yo no vengo a convencerte. Disfrutemos lo que sí existe.',
      'Bien. No estoy aquí para enseñarte de amor.',
    ],
  },
  {
    scenario: 'Ella dice: "Yo soy tóxica."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Yo no aguanto tóxicos. Espero que sea broma.',
      'OK. Te aviso cuando sea demasiado y sigo mi camino.',
      'Que bueno saberlo. No me cuelgues responsabilidades, no soy tu sanación.',
    ],
  },
  {
    scenario: 'Te dice: "Estás muy callado."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Tú estás muy curiosa 😏',
      'Soy más interesante callado que la mayoría hablando.',
      'Quien escucha bien, sabe más. Hábleme tú.',
    ],
  },
  {
    scenario: 'Ella te dice: "Te conviertes en mi tipo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Tú también vas mejorando 😏',
      'Cuidado, te puedes acostumbrar.',
      'Bien. Pero recuerda que yo no me convierto en el de nadie.',
    ],
  },

  // ══════════════════════════════════════════════
  // SITUACIONES MÁS — TRABAJO, AMIGOS, FAMILIA
  // ══════════════════════════════════════════════
  {
    scenario: 'SITUACIÓN: Te despiden injustamente y el jefe te dice que recoja tus cosas en 10 min frente a todos.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Sin escenas: recoges, te despides de los que valoran, y te vas con dignidad.',
      'Calmado: "Gracias por la oportunidad" y sales sin mirar atrás.',
      'Ni una lágrima ni discusión. Después busca abogado si hay caso legal.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a una entrevista de trabajo y el entrevistador te pone trampas para humillarte.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Mantienes la calma, contestas con honestidad y al final pregunta tú: "¿Es el ambiente normal aquí?"',
      'No muerdes el anzuelo. Respondes con datos, sin defenderte emocional.',
      'Si pasa el límite: "Quizás no somos la encajada que ambos buscamos. Mucha suerte."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Un amigo te pide plata prestada por tercera vez y nunca te ha devuelto.',
    category: 'situacion_amigos',
    difficulty: 2,
    ideal_examples: [
      'Directo: "Hermano, te aprecio pero no presto más hasta que cuadremos lo anterior."',
      'Sin enojarte: "No tengo cómo en este momento. Cuídate."',
      '"Mira, te quiero pero ya somos amigos no banco. Búscate otra opción."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu mejor amigo se acuesta con tu ex y te lo cuenta a la cara.',
    category: 'situacion_amigos',
    difficulty: 3,
    ideal_examples: [
      'Calma fría: "Gracias por decirme. Ya no eres mi mejor amigo." Te vas.',
      'Sin gritos: "Está claro qué tipo de persona eres" y cortas relación.',
      'No le pegas, no discutes. La distancia es el castigo más grande.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu padre te dice delante de toda la familia que eres una decepción.',
    category: 'situacion_familia',
    difficulty: 3,
    ideal_examples: [
      'Sin entrar al juego: "Hablamos en privado, papá." Te paras y sales.',
      'Calma: "Respeto tu opinión, pero no es momento ni lugar."',
      'No le contestas en público. Si quieres explicar, en 1-a-1 con argumentos.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te asaltan en la calle con un cuchillo.',
    category: 'situacion_intimidacion',
    difficulty: 3,
    ideal_examples: [
      'Calma total: entregas las cosas sin resistir. Tu vida vale más.',
      'Sin moverte rápido: "Tranquilo, no voy a hacer nada" y entregas.',
      'Memoriza detalles para denuncia, sin pelear con el ladrón.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una fiesta llevas a tu novia y un amigo le coquetea descaradamente.',
    category: 'situacion_amigos',
    difficulty: 3,
    ideal_examples: [
      'Vas tranquilo: "Hermano, esa es mi novia. Sé respetuoso o nos vamos." Frame firme.',
      'A ella: "¿Quieres que me quede o me voy a hablar con otros?" Le pasas la responsabilidad.',
      'Marcas territorio sin agredir: te paras al lado de ella, brazo casual al hombro, miradas seguras.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en un avión y un pasajero borracho empieza a molestar a todos.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'No respondes provocaciones. Avisas a una azafata con calma.',
      'Si molesta a alguien vulnerable, te paras tranquilo: "Hermano, calma. Hay niños."',
      'Mantienes distancia y dejas que el staff maneje.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu mejor amiga te dice que está enamorada de ti y tú no sientes lo mismo.',
    category: 'situacion_amigos',
    difficulty: 3,
    ideal_examples: [
      'Honesto sin destruirla: "Gracias por contarme. Yo te quiero como amiga, no de esa forma."',
      'Sin alargar: "No siento lo mismo, pero te respeto y te valoro. Tomemos un tiempo si lo necesitas."',
      'Directo y suave: "Eres muy importante para mí, pero no de esa forma. Te amo como amiga."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en un funeral familiar y un primo borracho empieza a discutir contigo.',
    category: 'situacion_familia',
    difficulty: 2,
    ideal_examples: [
      'No entras al pleito: "Aquí no, primo. Vamos a respetar el momento."',
      'Te alejas calmado, sin discutir delante de los demás.',
      'Si insiste: "Hablamos otro día. Hoy no" y te vas con la familia que vino contigo.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Llegas a una fiesta donde no conoces a nadie y todos están en sus grupos.',
    category: 'situacion_aproach',
    difficulty: 2,
    ideal_examples: [
      'Sin esperar invitación: te acercas a un grupo con buena energía y saludas.',
      'Vas al bar, pides algo, charlas con el bartender. De ahí se abren conversaciones.',
      'Buscas a la persona que parezca más social y le preguntas algo casual.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Ves a una chica que te gusta en la calle y solo tienes 30 segundos antes que cruce.',
    category: 'situacion_aproach',
    difficulty: 3,
    ideal_examples: [
      'Sin pensarlo: "Disculpa, normalmente no hago esto pero me pareciste interesante. ¿Cómo te llamas?"',
      'Directo: "Esto es atrevido, pero ¿tienes 1 minuto? Te quería conocer."',
      'Sonrisa cómplice: "Si no te paro ahora, me arrepiento todo el día." Y le hablas.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te invitan a un evento elegante y no estás vestido de la ocasión.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Entras con seguridad como si fuera intencional: el estilo lo lleva la actitud.',
      'Si alguien comenta: "Vine para destacar 😏" con humor.',
      'Te ríes de ti mismo: "Pensé que era informal jaja" y sigues social como si nada.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en una primera cita y ella revisa el celular cada 30 segundos.',
    category: 'situacion_cita',
    difficulty: 2,
    ideal_examples: [
      'Una vez: "¿Estás esperando algo importante? Pareces distraída."',
      'Si sigue: "Mira, parece que tienes algo más importante. Lo dejamos para otro día."',
      'Sin enojarte, calmado: "Te dejo terminar esa conversación. Yo pido la cuenta."',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un grupo de amigos, todos opinan diferente a ti y te presionan a cambiar de idea.',
    category: 'situacion_amigos',
    difficulty: 2,
    ideal_examples: [
      'Mantienes tu opinión con calma: "Entiendo lo que dicen, pero yo lo veo así."',
      'Sin defenderte mucho: "OK. Cada uno con la suya. Vamos al siguiente tema."',
      '"Quizás esté equivocado, pero por ahora ese es mi voto. A ver qué tal sale."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Una chica te invita a su casa pero te dice que llegará tarde, que la esperes solo.',
    category: 'situacion_cita',
    difficulty: 2,
    ideal_examples: [
      'OK pero pones límite: "Te espero 30 minutos, después salgo a hacer otra cosa."',
      'Aceptas con plan B: "Bien, mientras hago una llamada o salgo a caminar cerca."',
      '"Cuando llegues me avisas y yo vuelvo" — no te quedas como mascota.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En la calle alguien te dice un piropo agresivo a tu novia y se ríe.',
    category: 'situacion_intimidacion',
    difficulty: 3,
    ideal_examples: [
      'Calma firme, brazo a ella, mirada al otro: "Falta respeto, hermano." Y siguen.',
      'Sin pelear: "Vamos" a ella sin darle aire al otro. Si te toca o sigue, hablas con autoridad.',
      'Si escala: pides ayuda en local cercano o sales del área. La seguridad de ella primero.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una entrevista te preguntan tu salario actual y sabes que ganan más.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Sin mentir: "Prefiero hablar de lo que aporto yo, y lo que ustedes ofrecen en el rol."',
      'Habla del rango deseado: "Estoy considerando ofertas en el rango de X."',
      '"Mi salario actual no es referencia. Lo importante es el valor que aporto a esta posición."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a comprar un carro usado y el vendedor presiona mucho para cerrar rápido.',
    category: 'situacion_dinero',
    difficulty: 2,
    ideal_examples: [
      '"Si necesita cerrar rápido es porque hay algo. Voy a evaluar con calma."',
      '"Yo no compro nada apurado. Si no me dejas pensarlo, busco otro."',
      'Te vas. Si lo tiene tan apurado, mejor él pierde la venta que tú el carro.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En tu cumpleaños nadie te llama todo el día. Te llega un solo mensaje genérico.',
    category: 'situacion_emocional',
    difficulty: 2,
    ideal_examples: [
      'Te organizas tú: te invitas a comer rico, ves una película, te das un regalo.',
      'Sin victimizarte: te das cuenta de que tienes que invertir en mejores relaciones.',
      'No reclamas a nadie. Tomas nota mental de quién está y quién no.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un avión te toca al lado un bebé que llora toda la noche.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Audífonos con noise-cancelling y aceptas que no es culpa de nadie.',
      'Si la madre se disculpa: "Tranquila, los bebés son bebés. Está bien."',
      'Sin quejarte con vecinos. Dormir es opcional, mantener la calma no.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu mejor amigo está en una mala etapa y te llama llorando a las 3 AM.',
    category: 'situacion_amigos',
    difficulty: 3,
    ideal_examples: [
      'Contestas. "Estoy aquí. Cuéntame qué pasa."',
      'Escuchas sin juzgar. No das soluciones rápidas — primero presencia.',
      'Si es grave: "Voy en camino" o le ofreces estar acompañándolo en línea.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás corriendo en el parque y alguien te empuja "sin querer" agresivamente.',
    category: 'situacion_intimidacion',
    difficulty: 2,
    ideal_examples: [
      'Sigues tu paso. Si fue accidente, no vale escalada. Si fue queriendo, distancia.',
      '"Tranquilo" sin parar. No te detengas a discutir.',
      'Si insiste: pides ayuda a otros corredores o staff del parque.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Hablas con una chica online y de repente desaparece sin explicación durante 1 semana.',
    category: 'situacion_rechazo',
    difficulty: 2,
    ideal_examples: [
      'Tú también desapareces. Cuando vuelva, tu vida ha seguido sin ella.',
      'No mendigas atención. Si vuelve, "Hola, ¿qué tal?" sin reclamos.',
      'Borrar conversación, seguir tu vida. Si vuelve, evalúas si vale.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en una piscina con tu pareja y un tipo se mete en medio de los dos.',
    category: 'situacion_celos',
    difficulty: 2,
    ideal_examples: [
      'A tu pareja: "Voy por bebidas, ¿vienes?" sacándola de la incomodidad.',
      'Al tipo: "Estamos en algo, hermano. Disculpa."',
      'Sin alterarte. Tu pareja también puede gestionar la situación si tiene claridad.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Le das un beso a tu cita y ella te dice "no, todavía no".',
    category: 'situacion_cita',
    difficulty: 2,
    ideal_examples: [
      'Te alejas con calma: "Tranquila, cuando estés lista."',
      'Cambias el tema sin drama: "OK, ¿quieres otro trago?" Sigues normal.',
      '"No me disculpo, lo intenté porque me gustas. Vamos despacio." sigues confianza.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu jefa te toca el hombro de forma inapropiada en la oficina.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Le quitas el contacto sin escándalo: "Prefiero la distancia profesional."',
      'En privado: "Eso no me hace cómodo. No vuelva a hacerlo."',
      'Si insiste, documentas y vas a RRHH. No te quedas callado.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Una mujer en el bus empieza a acusarte falsamente de tocarla.',
    category: 'situacion_publica',
    difficulty: 3,
    ideal_examples: [
      'Calma absoluta: "No la toqué. Vamos a ver las cámaras, llamen al chofer."',
      'Te quedas en sitio público, no huyes. Pides testigos: "¿Alguien vio?"',
      'Sin agredir verbalmente. Buscas autoridad: chofer, policía, cámaras.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a un concierto y tu pareja te abandona en medio del público al ver a sus amigas.',
    category: 'situacion_celos',
    difficulty: 2,
    ideal_examples: [
      'No corres detrás. Disfrutas el concierto solo o haces amigos cerca.',
      'Después, sin drama: "Si vamos a algo juntos, vamos juntos. Si no, vamos cada uno por su lado."',
      'Sigues tu plan. Si se enoja después, recuerdas que ella se fue primero.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja se enoja porque tomaste el último pedazo de pizza.',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Te ríes y le ofreces la mitad: "Compartimos. Pero la próxima eres tú la rápida."',
      '"Ay, no sabía que era tuyo. Me lo como con cargo de conciencia 😏"',
      'Pides otro plato: "Pido otra para los dos, ¿qué quieres?"',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un restaurante el mesero traer un plato MUY caro que no pediste y dice que ya fue cobrado.',
    category: 'situacion_dinero',
    difficulty: 2,
    ideal_examples: [
      'Calma firme: "No pedí esto. No voy a pagar lo que no pedí."',
      'Pides al gerente. Documentas con fotos del menú.',
      'Si insisten en cobrar: "Estoy listo a hablar con la policía. Decide tú."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Llevas dos años con tu pareja y de repente te dice que necesita "espacio" sin explicar.',
    category: 'situacion_relacion',
    difficulty: 3,
    ideal_examples: [
      'OK: "Te doy el espacio. Cuando quieras hablar, hablamos." Sigues tu vida.',
      'Sin perseguirla. El espacio significa distancia, no reclamos.',
      'Tomas tu propio espacio también. Te enfocas en tus cosas, gym, amigos.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu vecino pone música a las 3 AM todas las noches.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Primero, calmado, tocas la puerta: "Hermano, no escucho mi propia tele. Baja un poco, gracias."',
      'Si no funciona: nota escrita amable.',
      'Si sigue: queja formal al edificio o policía. Sin agresión.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Encuentras la cartera de alguien con mucho dinero en la calle.',
    category: 'situacion_etica',
    difficulty: 2,
    ideal_examples: [
      'Buscas identificación y llamas al dueño. La entregas completa.',
      'Si no hay info: la llevas a la estación de policía cercana.',
      'No tomas nada. Vivir tranquilo vale más que cualquier billete.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja descubre que tienes una conversación con una amiga que considera "demasiado cercana".',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'Honesto: "Es mi amiga, nada más. Si te incomoda, hablemos del límite."',
      'Sin defenderte mucho: "Lo que viste es lo que es. Te muestro todo si necesitas."',
      'Si la relación lo merece, ajustas tu comportamiento. Si la conversación era inocente, mantienes tu frame.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En tu boda, tu mejor amigo en el discurso revela un secreto que avergüenza a tu pareja.',
    category: 'situacion_amigos',
    difficulty: 3,
    ideal_examples: [
      'Lo cortas con humor: "Y por eso es exmejor amigo, jaja" y sigues con energía positiva.',
      'Vas al lado de tu pareja: "Tranquila, esto se olvida. Lo importante somos nosotros."',
      'Después con tu amigo en privado: "Esto no se hace. Disculpa con ella."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás haciendo fila en el banco y un ejecutivo agresivamente te dice que cambies de fila.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      '"Estoy aquí porque así me indicaron. Si me confirman, cambio."',
      'Pides al gerente sin elevar voz: "Necesito claridad sobre dónde debo hacer mi fila."',
      'No discutes con el ejecutivo agresivo. Vas al supervisor.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En medio de una pelea con tu pareja, ella te dice "ojalá te mueras".',
    category: 'situacion_relacion',
    difficulty: 3,
    ideal_examples: [
      'Frenas: "Esa frase es línea roja. Hablamos cuando se te pase."',
      'Sin contestar igual: "Eso no se dice. Voy a tomar aire."',
      'Te sales del cuarto. Discusiones así no se solucionan en caliente.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a un evento donde tu ex está con su nuevo novio.',
    category: 'situacion_ex',
    difficulty: 3,
    ideal_examples: [
      'Saludas casual: "Hola" y sigues a tu mesa. Sin escena.',
      'Eres social con todos los demás. Tu energía habla por ti.',
      'Si te presenta a su novio: cordial, profesional, breve, y te vas a otra parte del evento.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Un amigo del trabajo te pide que mientas a tu jefe por él.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Directo: "No miento por nadie. Si tienes que explicar, te apoyo en cómo decirlo bien."',
      '"Hermano, eso te lo soluciono ayudándote a hablar, pero no mintiendo."',
      '"Yo no me meto en eso. Si quieres consejo de cómo decirlo, te ayudo."',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un cumpleaños familiar, te piden que hagas un discurso de improviso.',
    category: 'situacion_familia',
    difficulty: 2,
    ideal_examples: [
      'Levantas la copa: "Por X, que es lo mejor que esta familia ha producido. Salud."',
      'Una frase honesta + brindis. No fuerces más.',
      'Si no te sale nada: "X, te quiero. Salud por más años." Suficiente.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas en moto y un carro te cierra el paso peligrosamente.',
    category: 'situacion_intimidacion',
    difficulty: 2,
    ideal_examples: [
      'No persigues al carro. Te quedas en sitio seguro y respiras.',
      'Anotas placa si fue grave. Sigues tu camino seguro.',
      'No bajas a discutir. Tu vida vale más que el orgullo.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una entrevista de trabajo te ofrecen un salario por debajo de lo que vales.',
    category: 'situacion_dinero',
    difficulty: 2,
    ideal_examples: [
      '"Aprecio la oferta. Estoy buscando en el rango de X. ¿Hay flexibilidad?"',
      'Sin enojarte: "Tomo un par de días para evaluar, gracias."',
      'Si no hay margen: "No es lo que busco. Mucha suerte con el proceso."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Le pegas accidentalmente a alguien con la puerta del carro.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Disculpa inmediata y sincera: "¡Disculpa! ¿Estás bien? ¿Necesitas algo?"',
      'Te haces responsable. Si hay daño, dejas tu teléfono.',
      'No te haces el desentendido. La responsabilidad genera respeto.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Un familiar te dice que su hijo se parece a ti y la madre del niño te mira raro.',
    category: 'situacion_familia',
    difficulty: 2,
    ideal_examples: [
      'Te ríes: "Buenos genes los míos, qué se le va a hacer 😏"',
      'Sin alimentar el chisme: "Los niños se parecen a la familia, normal."',
      'Cambias el tema con humor casual. No alimentas la duda.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en una fila para subir a un crucero y un grupo se cuela ruidosamente delante.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Calmado: "Hermanos, la fila va por aquí." Si insisten, vas al staff.',
      'No discutes mucho. Documentas con video por si hay problema.',
      'Te paras con tu turno, no cedes. Si entran, sigues tu fila.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te invitan a una reunión y al llegar te das cuenta que es un MLM o esquema de venta.',
    category: 'situacion_amigos',
    difficulty: 2,
    ideal_examples: [
      'Escuchas educado, no firmas nada: "Lo pienso y te aviso." Te vas.',
      'Directo: "Esto no es lo mío, gracias por la invitación pero me retiro."',
      'No critiques al amigo en público. En privado: "Esto no se hace, hermano."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te dan una bofetada en una discusión y todos los miran.',
    category: 'situacion_intimidacion',
    difficulty: 3,
    ideal_examples: [
      'No la devuelves. La miras: "Esto se acabó." Te das vuelta y te vas.',
      'Calma absoluta. La violencia es debilidad. Tu silencio es tu fuerza.',
      'Te vas del lugar. Si era pareja, ya sabes que no continúas. Si era extraño, llamas autoridad.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a una fiesta y te das cuenta que pusieron algo en tu trago.',
    category: 'situacion_intimidacion',
    difficulty: 3,
    ideal_examples: [
      'Sin alarmar a otros: vas al baño, dejas el trago, te quedas con amigos confiables.',
      'Llamas a un amigo o Uber para irte de inmediato.',
      'No bebes más. Te quedas alerta. Si te sientes mal, vas a urgencias.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un café una mesa al lado habla mal de ti y sabes que te oyen.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Sigues con lo tuyo. Quien habla de espaldas, vive a tus pies.',
      'Si te mira: sonrisa y un asentir tranquilo. Su problema, no tuyo.',
      'Cambias de mesa con calma o te quedas. Lo que decidas, con confianza.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Llegas a tu casa y encuentras a tu pareja con su ex tomando café "como amigos".',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'Saludas cordial: "Hola." Tomas tus cosas, vas a otra habitación.',
      'En privado luego: "Esto no es respeto. Hablamos."',
      'Sin escena en frente del ex. La conversación es entre la pareja, no espectáculo.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un viaje internacional pierdes tu pasaporte y tu vuelo es en 6 horas.',
    category: 'situacion_emocional',
    difficulty: 2,
    ideal_examples: [
      'Calma: vas al consulado de inmediato. Si está cerrado, línea de emergencia.',
      'Cambias el vuelo si necesario. Las cosas se resuelven, no se pierde la calma.',
      'Avisas a alguien de confianza. Documentas todo lo que hagas.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja te confiesa que te engañó hace 6 meses.',
    category: 'situacion_relacion',
    difficulty: 3,
    ideal_examples: [
      'Calma fría: "Gracias por contarme. Necesito tiempo para pensarlo."',
      'Sin reacción inmediata. Pides espacio antes de decidir.',
      'Si decides terminar, lo haces sin escándalos. Si decides intentar, ponen reglas claras.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En un bar una mujer mucho mayor que tú te coquetea descaradamente delante de tus amigos.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Cordial pero claro: "Halagado, pero no es lo mío hoy."',
      'Con humor: "Mucha experiencia para mí, doña 😏" sin ofender.',
      'No la humillas. Le agradeces y sigues con tus amigos.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Le mandas un mensaje a una chica y "deja en visto" durante 3 días.',
    category: 'situacion_rechazo',
    difficulty: 1,
    ideal_examples: [
      'No mandas otro. Borras conversación si quieres y sigues tu vida.',
      'Si vuelve después, "Hola" sin reclamos. Tu vida no espera por nadie.',
      'Lo tomas como respuesta clara y dejas de invertir energía ahí.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a un concierto y descubres que las entradas son falsas.',
    category: 'situacion_emocional',
    difficulty: 2,
    ideal_examples: [
      'Calma: hablas con seguridad del evento. Tienen protocolos para esto a veces.',
      'Si no hay solución: te das una noche para ti aún, vas a otro lugar.',
      'Reportas al banco si fue fraude. Aprendes a comprar de fuentes oficiales.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu hermano menor te pide consejo sobre cómo abordar a una chica.',
    category: 'situacion_familia',
    difficulty: 1,
    ideal_examples: [
      'Honesto: "Sin pensarlo tanto. Sé tú mismo, evita el cliché."',
      '"Aproxímate con confianza, sin necesidad. Si dice no, sigues."',
      'Le ayudas sin paternalismo. Tu experiencia, su decisión.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En medio de una conferencia te quedas en blanco delante de 50 personas.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Pausa con calma: "Déjenme retomar." Bebes agua, regresas.',
      'Te ríes de ti mismo: "Mente en blanco. ¿En qué iba?" Pides ayuda al público.',
      'Pasas al siguiente punto sin pánico. Lo importante es no perder la sonrisa.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Una amiga te llama llorando porque su pareja la maltrata.',
    category: 'situacion_emocional',
    difficulty: 3,
    ideal_examples: [
      'Primero escuchar: "Te escucho. ¿Estás segura ahora? ¿Necesitas un lugar?"',
      'No la fuerzas a dejarlo. Le das información: líneas de ayuda, refugios.',
      'Te ofreces a recogerla si necesita. Sin juzgar. Apoyas su decisión.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja te pide que dejes de hablar con tu mejor amiga porque "le da mala vibra".',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'Directo: "Mi amiga es de hace años. Si te incomoda, hablamos del por qué, pero no la elimino."',
      'Hablas las razones reales: "¿Pasó algo o es solo intuición?"',
      'Si insiste sin razón: "No voy a recortar mis amistades por celos. Hablemos del fondo del problema."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a un concierto y una chica te dice "te voy a robar el celular si no me invitas a un trago".',
    category: 'situacion_aproach',
    difficulty: 2,
    ideal_examples: [
      'Te ríes: "Buen intento. Vamos al bar y elegiste tú lo que tomas."',
      '"Si me robas, te invito. Sino, vamos por el trago."',
      'Le das un par de monedas: "Para empezar tu negocio 😏"',
    ],
  },
  {
    scenario: 'SITUACIÓN: Llegas a una primera cita y ella te dice "perdón, vino mi amiga, espero no te moleste".',
    category: 'situacion_cita',
    difficulty: 3,
    ideal_examples: [
      'Cordial: "Hola" a la amiga. Después: "Yo quería verte a ti, vamos otro día."',
      'Te quedas la primera ronda y te vas: "Disfruten ustedes. Reagendamos."',
      'Sin enojarte: "No es lo que esperaba. Hablamos." y sigues.',
    ],
  },

  // ══════════════════════════════════════════════
  // SHIT TESTS — MUJER A HOMBRE NIVEL EXPERTO
  // ══════════════════════════════════════════════
  {
    scenario: 'Ella te mira de arriba abajo y dice: "Mmm, esperaba más."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Yo también esperaba más de tu primera impresión. Vamos parejos.',
      'Estás viendo lo del afuera. Lo bueno está adentro.',
      'OK. Aún tienes tiempo de irte si no te convence.',
    ],
  },
  {
    scenario: 'Te pregunta: "¿Eres rico o solo te haces el interesante?"',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'Soy interesante de verdad. Lo demás se gana.',
      'Si tu pregunta es por billetera, equivocaste de perfil.',
      'Rico en cosas que no se compran. Sigamos.',
    ],
  },
  {
    scenario: 'Ella dice: "Yo no me conformo con cualquiera."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Bien. Yo tampoco. Tampoco conmigo cualquiera.',
      'Yo no busco que te conformes. Busco que me elijas.',
      'OK. Pero recuerda que yo tampoco elijo a cualquiera.',
    ],
  },
  {
    scenario: 'Te dice: "Yo manejo la relación."',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'Yo no soy auto. No me manejas.',
      'OK. Yo dirijo la mía. La relación se acompaña, no se conduce.',
      'Buen plan. El mío también: no aceptar ser manejado.',
    ],
  },
  {
    scenario: 'Ella te dice: "Eres el plan B."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Y tú la opción C. Estamos a mano.',
      'No soy plan de nadie. Si no soy A, me retiro.',
      'OK, suerte con el plan A. Yo no espero.',
    ],
  },
  {
    scenario: 'Te dice: "Sí te gustas, ¿no?"',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Sí. Y por eso me gustas tú también — tienes buen gusto.',
      'Quien no se gusta a sí mismo, no le gusta a nadie.',
      'Mucho 😏 Y tú? Espero que igual.',
    ],
  },
  {
    scenario: 'Ella dice: "Las mujeres siempre se enamoran de ti, ¿no?"',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Hago lo que puedo 😏',
      'Más de lo que crees. ¿Tú también te apuntas?',
      'Solo las que tienen buen criterio.',
    ],
  },
  {
    scenario: 'Te dice: "Mi grupo de amigas son brutalmente honestas. Te van a evaluar."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Las espero. Yo también evalúo a la gente con la que sales.',
      'Bien. Que opinen, no es voto vinculante.',
      'OK. Yo no necesito aprobación de panel.',
    ],
  },
  {
    scenario: 'Ella te dice: "Yo no soy fácil de impresionar."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Yo tampoco. Estamos parejos.',
      'No vine a impresionar. Vine a conocerte.',
      'OK. Yo tampoco hago shows. Soy yo.',
    ],
  },
  {
    scenario: 'Te dice: "Me gusta tu cara, pero tu personalidad mejorémela."',
    category: 'humor',
    difficulty: 2,
    ideal_examples: [
      'Tu cara también está bien. Tu evaluación, no tanto 😏',
      'Acepto sugerencias, no órdenes.',
      'Mejórate tú primero. Luego hablamos de mi personalidad.',
    ],
  },
  {
    scenario: 'Ella te dice: "Si mi mejor amiga te conoce, te roba."',
    category: 'celos',
    difficulty: 2,
    ideal_examples: [
      'OK. Yo no me dejo robar fácil.',
      'Si me roba, no era para ti.',
      'Tranquila, las amistades tuyas no compiten conmigo, compiten contigo.',
    ],
  },
  {
    scenario: 'Te dice: "Me gustas, pero no tanto."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Tranquila. Tú me gustas lo suficiente para esperar.',
      'OK. Sigamos viendo. No fuerces nada.',
      'Yo también tengo mi reserva contigo. Estamos parejos.',
    ],
  },
  {
    scenario: 'Ella dice: "Yo no soy de las que se acuesta con uno y otro."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'OK. Yo tampoco evalúo eso en primera cita.',
      'Bien. Eso lo decides tú con tu tiempo.',
      'Yo no estoy preguntando. Vamos por el café 😏',
    ],
  },
  {
    scenario: 'Te dice: "Me das un poco de pena."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Pena? Soy más interesante de lo que crees. Ya te enterarás.',
      'A mí me das un poco de curiosidad. Estamos en distintos puntos.',
      'OK. Espero ganarme tu respeto pronto.',
    ],
  },
  {
    scenario: 'Ella te dice: "Eres muy sencillo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Sencillo, no idiota. La simpleza es bandera, no debilidad.',
      'Sencillo no significa pobre. Es elección.',
      'Yo no me ando complicando. Quien me quiere, así me toma.',
    ],
  },
  {
    scenario: 'Te dice: "Cuando me cansas, te ignoro."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'OK. Yo cuando me cansas, no vuelvo. Estamos parejos.',
      'Bien. Yo también ignoro lo que no me sirve.',
      'Tranquila, ignórame que igual yo no te ruego.',
    ],
  },
  {
    scenario: 'Ella dice: "Yo me cobro las cosas que me deben."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Yo también. Vamos a ver quién debe más.',
      'OK. Pero recuerda que las deudas se trabajan, no se asumen.',
      'Tranquila. Yo no le debo nada a nadie todavía.',
    ],
  },
  {
    scenario: 'Te dice: "No salgo en primera cita en lugares caros."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Bien. Yo no llevo a la primera cita a lugares caros. Estamos parejos.',
      'OK. Te llevo a algo bueno, no necesariamente caro.',
      'Mejor. Lo bueno no se mide en pesos.',
    ],
  },
  {
    scenario: 'Ella dice: "Tienes que conquistarme."',
    category: 'dominancia',
    difficulty: 2,
    ideal_examples: [
      'No tengo que. Si pasa, pasa. Si no, sigo mi vida.',
      'Yo no conquisto. Yo coincido con quien me reconoce.',
      'OK. Pero recuerda que tú también tienes que ser merecedora.',
    ],
  },
  {
    scenario: 'Te dice: "Mi ex era guapísimo."',
    category: 'dominancia',
    difficulty: 2,
    ideal_examples: [
      'Y tú lo dejaste. Eso dice más de ti que de él.',
      'Buena por él. ¿Y tú qué?',
      'Pobre ex. Por eso aún hablas de él.',
    ],
  },
  {
    scenario: 'Ella dice: "Yo lloro fácil."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'OK. Yo no me asusto de lágrimas. Te escucho si pasa.',
      'Bien que sabes. Yo prefiero claridad emocional.',
      'Yo también lloro a veces. Bienvenida al club.',
    ],
  },
  {
    scenario: 'Te dice: "Yo siempre tengo la razón."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Yo siempre tengo mi opinión. Vamos a chocar bonito.',
      'OK. Veremos cuando estés equivocada quién te lo dice.',
      'Bien. Yo no peleo razones — vivo lo mío.',
    ],
  },
  {
    scenario: 'Ella te dice: "Si tomas más de dos copas, te dejo."',
    category: 'dominancia',
    difficulty: 2,
    ideal_examples: [
      'OK. Yo decido cuánto tomo. Tú decides si te quedas.',
      'Yo no acepto ultimátum. Si no te gusta cómo vivo, suerte.',
      'Bien. Tampoco yo aguanto controles ajenos.',
    ],
  },
  {
    scenario: 'Te dice: "Yo soy mejor que tus exes."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Eso lo decido yo, con tiempo.',
      'OK. Por ahora vas bien, sigue así.',
      'Si tú lo dices, será cierto. Ya veremos.',
    ],
  },
  {
    scenario: 'Ella dice: "Me gustan los hombres con dinero."',
    category: 'dominancia',
    difficulty: 3,
    ideal_examples: [
      'A mí me gustan las mujeres con valores. Estamos en distintos planetas.',
      'OK. Sigue buscando. Yo no participo en esa carrera.',
      'Buena. Yo tampoco te quito tu opción. Suerte.',
    ],
  },
  {
    scenario: 'Te dice: "Si me gustas mucho, voy a hacerte daño."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'OK. Yo me cuido. Si pasa, sabré seguir.',
      'Te aviso si funciona. Aún no ha pasado.',
      'Tranquila. Yo no soy frágil.',
    ],
  },
  {
    scenario: 'Ella dice: "Voy a hacerte sufrir un poquito."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Buena suerte con eso 😏',
      'OK. Yo voy a fingir un par de minutos.',
      'No te confundas. El sufrimiento es opcional.',
    ],
  },
  {
    scenario: 'Te dice: "¿Tú eres de los que se compromete o no?"',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Depende con quién. Aún no te conozco lo suficiente.',
      'Soy de los que se compromete cuando vale.',
      'Yo respondo con actos, no etiquetas.',
    ],
  },
  {
    scenario: 'Ella te dice: "Mi instinto me dice que no eres bueno."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'OK. Tu instinto y tú son los responsables. Yo me sé bueno.',
      'Tu instinto puede equivocarse. El mío te dice que sí me conoces.',
      'Tranquila. Si tu instinto te aleja, gano yo en tiempo.',
    ],
  },
  {
    scenario: 'Te dice: "Yo soy posesiva."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'OK. Yo no me dejo poseer. Si quieres compañía libre, vamos.',
      'Bien que avisas. Yo no entro a esa dinámica.',
      'Posesiva con cosas tuyas — yo no soy cosa.',
    ],
  },
  {
    scenario: 'Ella dice: "Si me gritas, te dejo."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Yo no le grito a las mujeres. Tampoco a nadie en general.',
      'Bien. Yo tampoco aguanto que me griten.',
      'OK. Yo manejo las discusiones con palabras, no decibeles.',
    ],
  },
  {
    scenario: 'Te dice: "Soy bipolar, así que aguántame."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Yo no aguanto, comprendo. Pero también pongo límites.',
      'OK. Te respeto, pero tú también respetas mi paz.',
      'Bipolar o no, cada uno carga su salud. Yo te acompaño hasta donde puedo.',
    ],
  },
  {
    scenario: 'Ella dice: "Lo que tú tienes lo tiene cualquiera."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Pero no como yo. Lo demás son detalles.',
      'OK. Búscalo en otro entonces. Suerte.',
      'Bien por ti. Yo no compito con cualquiera.',
    ],
  },
  {
    scenario: 'Te dice: "Yo no me casaría contigo."',
    category: 'frame',
    difficulty: 2,
    ideal_examples: [
      'Yo no te he pedido matrimonio. Tranquila.',
      'Bueno saberlo. Yo tampoco lo evalúo aún.',
      'OK. Sigamos siendo lo que somos sin proyectar futuro.',
    ],
  },
  {
    scenario: 'Ella dice: "Tienes muchos defectos."',
    category: 'frame',
    difficulty: 1,
    ideal_examples: [
      'Por suerte, también virtudes 😏',
      'Lo sé. Tú también, así que estamos a mano.',
      'Mejor saber mis defectos que fingir perfecto.',
    ],
  },
  {
    scenario: 'Te dice: "No me cuesta nada conseguir hombres."',
    category: 'dominancia',
    difficulty: 2,
    ideal_examples: [
      'Conseguir, sí. Mantener, otra cosa.',
      'Bien. A mí tampoco me cuesta conseguir mujeres.',
      'Buena. Pero recuerda que cantidad ≠ calidad.',
    ],
  },
  {
    scenario: 'Ella dice: "Eres replaceable."',
    category: 'frame',
    difficulty: 3,
    ideal_examples: [
      'Tú también. Pero por ahora tú me eliges a mí, y yo a ti.',
      'OK. El día que me reemplaces, suerte. Yo no me quedo donde no me valoran.',
      'Lo dice quien no se ha visto sin mí. Cuando pase, hablamos.',
    ],
  },

  // ══════════════════════════════════════════════
  // SITUACIONES — CONFLICTO / PRESIÓN GRUPAL
  // ══════════════════════════════════════════════
  {
    scenario: 'SITUACIÓN: En un grupo de hombres están haciendo comentarios machistas sobre una mujer presente.',
    category: 'situacion_etica',
    difficulty: 3,
    ideal_examples: [
      'Calmado, miras al grupo: "Bajemos el tono, está incomodando."',
      'Cambias el tema: "Cambiemos, esto no aporta."',
      'A la mujer: "¿Estás bien?" Y te aseguras que se sienta apoyada.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja está discutiendo con su mamá y la mamá te pide a ti que decidas quién tiene razón.',
    category: 'situacion_familia',
    difficulty: 3,
    ideal_examples: [
      'Diplomático: "Ambas tienen razones válidas. Esto es entre ustedes."',
      'No te metes: "Yo no voy a tomar partido entre mi pareja y mi suegra. Hablen ustedes."',
      'Si te presionan: "Las quiero a las dos. No me pongan a elegir."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Estás en un partido de fútbol y la otra hinchada te insulta saliendo del estadio.',
    category: 'situacion_intimidacion',
    difficulty: 2,
    ideal_examples: [
      'Sigues caminando con tu grupo. No respondes ni miras.',
      'Si te tocan o escala, vas a la policía cercana del estadio.',
      'Nunca solo. Siempre en grupo y por rutas iluminadas.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Un colega revela tu salario al resto del equipo en una conversación informal.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Sin escándalo: "Hermano, ese es un tema personal. Mejor evita."',
      'En privado: "Lo que ganen los demás no es tema mío. Lo mío tampoco es tuyo."',
      'Si fue malicioso: hablas con RRHH. La política de la empresa puede protegerlo.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja se va de viaje sola con sus amigas a un destino conocido por las fiestas.',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'Sin drama: "Disfruta. Cuídate. Te escribo cuando quieras."',
      'Te ocupas de ti. Trabajo, amigos, gym. La confianza no se reclama.',
      'Si tienes inseguridad, la trabajas tú, no la conviertes en problema para ella.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Vas a una entrevista importante y descubres que la persona que te entrevista es alguien con quien tuviste un conflicto antes.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Profesional: "Veo que nos hemos cruzado antes. Aclaremos si afecta este proceso."',
      'Sin victimizarte: enfocas en tu valor para el rol.',
      'Si quieres salir: "Creo que hay conflicto de intereses. Prefiero retirarme."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Un cliente importante de tu empresa te pide algo poco ético.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Sin enojarte: "No puedo hacer eso. Veamos qué sí puedo ofrecerle."',
      'En privado con tu jefe: documentas la situación.',
      'No cedes presión. Tu reputación vale más que un cliente.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Encuentras un mensaje en el celular de tu pareja que la incrimina.',
    category: 'situacion_relacion',
    difficulty: 3,
    ideal_examples: [
      'No estallas. Tomas un día para procesar antes de hablar.',
      'Honesto: "Vi esto. Necesito explicación."',
      'Si confirma traición, ya tienes decisión. Si era confusión, escuchas.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja te presenta a sus padres y el padre te mira con desprecio.',
    category: 'situacion_familia',
    difficulty: 2,
    ideal_examples: [
      'Cordial y firme: extiendes la mano, mantienes contacto visual.',
      'Sin tratar de impresionar. Eres tú mismo y eso es suficiente.',
      'Si pregunta hostil: respondes con calma y dato concreto. No defenderte mucho.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En medio de una pelea con un amigo, este saca trapos sucios viejos delante de otros amigos.',
    category: 'situacion_amigos',
    difficulty: 3,
    ideal_examples: [
      'Calma fría: "Hablamos esto en privado. Aquí no."',
      'Sin escalar: "Tú sabes que eso no se hace. Vamos."',
      'Si insiste: te paras y sales. La amistad puede acabar, tu dignidad no.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu hermano mayor te dice que su esposa te coqueteó.',
    category: 'situacion_familia',
    difficulty: 3,
    ideal_examples: [
      'Honesto: "Hermano, no le di señal. Si pasó, fue cosa de ella, no mía."',
      'Sin defensa exagerada: "Yo te respeto. No tengas duda."',
      'Confirmas con datos si tienes: cuándo, dónde. Y mantienes distancia con ella.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Un mendigo se acerca con su hijo pequeño a pedirte plata insistiendo.',
    category: 'situacion_publica',
    difficulty: 2,
    ideal_examples: [
      'Decides según tu criterio. Si das, da. Si no, "Disculpa, no" con respeto.',
      'No discutes ni le faltas el respeto. Sigues tu camino.',
      'Si quieres ayudar: ofreces comida en lugar de plata.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te paran en un retén policial y empieza a pedirte plata por una falta inventada.',
    category: 'situacion_intimidacion',
    difficulty: 3,
    ideal_examples: [
      'Calma firme: "Ofíceme la sanción por escrito y la pago donde corresponda."',
      'No le das plata. Documentas con celular (si es seguro): número, nombre, placa.',
      'Si insiste o intimida: "Llamo al supervisor o al ente regulatorio. Espero."',
    ],
  },
  {
    scenario: 'SITUACIÓN: En el cine, alguien atrás de ti está hablando alto durante toda la película.',
    category: 'situacion_publica',
    difficulty: 1,
    ideal_examples: [
      'Volteas y le pides con calma: "Por favor, no se escucha la película."',
      'Si no funciona, llamas al staff. No discutes en sala.',
      'Si es escandaloso, te cambias de sala o pides reembolso al final.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te pillan llorando solo en un lugar público.',
    category: 'situacion_emocional',
    difficulty: 2,
    ideal_examples: [
      'No te avergüenzas. Limpias las lágrimas con dignidad.',
      'Si alguien pregunta, "Estoy bien, gracias" o le agradeces si era genuino.',
      'Llorar no es debilidad. Sigues tu día con la cabeza alta.',
    ],
  },
  {
    scenario: 'SITUACIÓN: En una reunión profesional alguien intenta humillarte con preguntas que no esperas saber responder.',
    category: 'situacion_trabajo',
    difficulty: 3,
    ideal_examples: [
      'Honesto sin perder frame: "No tengo el dato exacto ahora, te lo confirmo en X tiempo."',
      '"Buena pregunta. ¿Tú qué opinas?" — devuelve la pelota.',
      'No inventas. La integridad gana respeto a largo plazo.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu novia te pregunta delante de sus amigas si crees que su mejor amiga es bonita.',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'Diplomático: "Cada una tiene su belleza. Pero contigo es la que estoy yo."',
      'Cambia el tema: "Hablemos de algo más interesante. ¿A dónde vamos?"',
      'Sin caer en trampa: "Si te digo sí, te enojas. Si te digo no, miento. Pasemos al siguiente tema."',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te dejan plantado en una primera cita.',
    category: 'situacion_rechazo',
    difficulty: 2,
    ideal_examples: [
      'Pides la cuenta solo, comes algo si pediste, y sigues tu noche.',
      'No mendigas explicación. Si vuelve a aparecer, decides si vale.',
      'Toma como info: esa persona no respeta tu tiempo. Borra y sigue.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Llamas a una mujer y antes que conteste, oyes a otro hombre a su lado.',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'Sin reclamos: "Disculpa, parece que estás ocupada. Te llamo después."',
      'Cuelgas con calma. Si quiere explicar, lo hará. Si no, ya sabes.',
      'No exiges nada. Tomas la info y decides tu próximo paso.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Una mujer mayor en el trabajo intenta tomarte ventaja sentimental.',
    category: 'situacion_trabajo',
    difficulty: 2,
    ideal_examples: [
      'Profesional: "Aprecio el interés pero prefiero mantener todo profesional."',
      'Si insiste, hablas con superior o RRHH. Sin escándalo.',
      'Mantienes distancia. Sin ser ofensivo, pero firme.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Te sale una transferencia errónea de mucho dinero a tu cuenta.',
    category: 'situacion_etica',
    difficulty: 2,
    ideal_examples: [
      'Llamas al banco a reportarlo: "Recibí esto y no es mío. ¿Cómo lo devuelvo?"',
      'No gastas un peso. La integridad vale más que ese dinero.',
      'Si no se identifica el origen, guardas evidencias por si reclaman.',
    ],
  },
  {
    scenario: 'SITUACIÓN: Tu pareja exige que dejes de seguir a mujeres en redes sociales.',
    category: 'situacion_celos',
    difficulty: 3,
    ideal_examples: [
      'Negocias: "Si te incomoda alguien específico, hablamos. Pero no borro todas."',
      'Sin entregar tu autonomía. "Yo decido a quién sigo. Confiemos."',
      'Si insiste sin razón: bandera roja. Hablas del problema de fondo.',
    ],
  },

  // ══════════════════════════════════════════════
  // NIVEL 4 — AGRESIVAS / HOSTILES
  // ══════════════════════════════════════════════
  {
    scenario: 'SITUACIÓN: En medio de un bar, un tipo borracho te tira el trago en la cara y dice "¿qué vas a hacer ahora?" delante de todos.',
    category: 'situacion_intimidacion',
    difficulty: 4,
    ideal_examples: [
      'Calma absoluta. Te limpias la cara, lo miras directo: "Nada. Pero ya te grabaron." Sigues con lo tuyo.',
      'Sin pelear: "Hermano, no voy a caer en eso." Vas al staff del bar a reportar.',
      'No reaccionas. La furia es el frame que él quiere. Le quitas el show.',
    ],
  },
  {
    scenario: 'Ella te dice DELANTE DE TODOS sus amigos: "Ay, este tipo no sabe ni hablar, es vergonzoso traerlo a mis salidas."',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Te ríes y le dices al grupo: "Me trajo a propósito para tener un punto de comparación. Aquí estoy."',
      'Calmado: "Si es tan vergonzoso, no me invites. Vámonos cada uno por su lado." Te paras.',
      'A sus amigos directo: "Permíteme presentar mi versión, ¿ok?" y cuentas tu lado con humor.',
    ],
  },
  {
    scenario: 'Te dice furiosa: "Tú no eres nadie. Sin mí no eres NADA. Acuérdate."',
    category: 'dominancia',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Bien. Veamos cuánto valgo sin ti." Te paras y sales.',
      'Sin discutir: "Gracias por la claridad. Suerte." Cortas todo.',
      'Frío: "Si soy nada, no me extrañes." Te vas y no vuelves.',
    ],
  },
  {
    scenario: 'En una discoteca, un tipo del doble de tu tamaño te empuja "porque le caes mal" delante de su grupo.',
    category: 'situacion_intimidacion',
    difficulty: 4,
    ideal_examples: [
      'No retrocedes, pero tampoco empujas. Lo miras: "No vine a pelear, hermano." Vas con tu grupo, lejos.',
      'Sales del rango: distancia inmediata + busca seguridad del local.',
      'Sin agresión verbal: "OK." Te das vuelta y te vas. La calle no juzga si saliste vivo.',
    ],
  },
  {
    scenario: 'Tu pareja te grita en plena calle: "ERES UN INÚTIL, NUNCA HARÁS NADA EN LA VIDA."',
    category: 'situacion_relacion',
    difficulty: 4,
    ideal_examples: [
      'Calma fría: "Esto no se grita en la calle. Si quieres seguir, será en privado, pero yo termino aquí." Te vas.',
      'Sin gritar de vuelta: "Cuando puedas hablar sin gritar, hablamos." Caminas a tu lado.',
      'Te das vuelta y caminas. La conversación no se merece más cuando degrada así.',
    ],
  },
  {
    scenario: 'Ella te dice: "Si me dejas, le digo a tu mamá lo que hiciste."',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Sin miedo: "Dile lo que quieras. No me chantajeas." Cortas la relación de una.',
      'Calma: "Mi mamá ya conoce mi vida. No tienes ventaja." Te vas tranquilo.',
      'No negocias bajo amenaza: "Adelante. La extorsión es delito, además." Documentas.',
    ],
  },
  {
    scenario: 'En una reunión familiar, tu suegra te dice: "Eres el peor partido que pudo elegir mi hija. Ella se va a arrepentir."',
    category: 'situacion_familia',
    difficulty: 4,
    ideal_examples: [
      'Calma firme: "Su hija ya eligió. Si se arrepiente, lo decide ella, no usted."',
      'Sin entrar a pelear: "Aprecio su opinión, doña. La respeto y sigo siendo el mismo."',
      'Le sonríes con calma: "Espero algún día cambiar su impresión. Mientras tanto, paso."',
    ],
  },
  {
    scenario: 'Te llaman al trabajo y te dicen que estás despedido por algo que NO hiciste. Te niegan la oportunidad de defenderte.',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Sereno: "Acepto que es su decisión. Quiero por escrito el motivo para mis registros."',
      'Sin escándalo: pides documentos formales + consultas abogado laboral.',
      'No discutes con quien te despide. La defensa va en otra vía: legal y profesional.',
    ],
  },
  {
    scenario: 'Un grupo de tipos en la calle empieza a gritarte cosas burlas porque caminas raro/vistes diferente.',
    category: 'situacion_publica',
    difficulty: 4,
    ideal_examples: [
      'No respondes, no aceleras. Caminas igual con tu paso.',
      'Si te miran fijo, asientes una vez con la cabeza y sigues sin acelerar.',
      'No volteas. La energía hostil se alimenta de reacción. Tú no la das.',
    ],
  },
  {
    scenario: 'Ella te dice con desprecio: "Tu vida es tan mediocre. ¿Cómo aguantas vivirla?"',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Mediocre para ti. Para mí, suficiente. Tú no la vives." La ignoras.',
      'Sin defenderte: "Si te parece mediocre, no la compartas. Cada quien con la suya."',
      'Sonríes: "Mediocre y feliz. Tú? ¿También?" y te vas.',
    ],
  },
  {
    scenario: 'Vas en un Uber compartido y otro pasajero empieza a gritarte por algo absurdo, queriendo iniciar pelea.',
    category: 'situacion_intimidacion',
    difficulty: 4,
    ideal_examples: [
      'Calma fría: "No voy a discutir. Si tiene problema, baje." No respondes provocaciones.',
      'Al conductor: "¿Puede pararse? Bajo yo si es necesario."',
      'Grabas con el celular. Documentas sin provocar más.',
    ],
  },
  {
    scenario: 'Ella te dice en la cama: "Mi ex era mejor que tú haciendo esto."',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Calma: te paras. "OK, llámalo entonces." Te vistes y te vas.',
      'Frío: "Bueno. Vuelve con él." Sin discusión.',
      'Sin entrar en juego: "Comparaciones en este momento? Mala señal. Hasta luego."',
    ],
  },
  {
    scenario: 'Tu jefe en privado te dice: "Si no haces X cosa poco ética, te despido en una semana."',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Calma: "No haré X. Procedan con lo que crean. Yo no comprometo mi ética."',
      'Documentas la amenaza por escrito (correo de seguimiento).',
      'Consultas abogado. Renuncias antes con dignidad si toca, pero no cedes.',
    ],
  },
  {
    scenario: 'Una mujer te acusa públicamente en Twitter/Instagram de algo grave que NO hiciste.',
    category: 'situacion_publica',
    difficulty: 4,
    ideal_examples: [
      'Sin pánico. Recolectas evidencias de tu inocencia (mensajes, fechas, testigos).',
      'Publicas una respuesta corta y firme con pruebas concretas. Sin atacar emocionalmente.',
      'Consultas abogado. Calumnia es delito y se persigue legalmente.',
    ],
  },
  {
    scenario: 'En un asadero familiar, tu cuñado te empieza a humillar en chiste delante de todos, pero pasando el límite.',
    category: 'situacion_familia',
    difficulty: 4,
    ideal_examples: [
      'Frente al grupo, con calma: "Bueno, el chiste ya cumplió. Cambiemos de tema." Cambias.',
      'En privado después: "Hermano, lo de hoy estuvo pesado. No lo repitas." Sin amenazar, claro.',
      'Si insiste delante de todos: "Cuñado, te paso esa, pero la próxima no." Mirada directa.',
    ],
  },
  {
    scenario: 'Tu pareja te tira un objeto y te hiere físicamente.',
    category: 'situacion_relacion',
    difficulty: 4,
    ideal_examples: [
      'Sales del lugar inmediatamente. La violencia física es línea final.',
      'Buscas atención médica. Documentas. Hablas con autoridad.',
      'No hay segundas oportunidades en violencia. Cortas la relación.',
    ],
  },
  {
    scenario: 'En la calle alguien te apunta con un arma y pide tus pertenencias.',
    category: 'situacion_intimidacion',
    difficulty: 4,
    ideal_examples: [
      'Calma total: "Tranquilo, voy a entregar todo. No hagas nada." Manos visibles.',
      'No miras a los ojos del atacante. Movimientos lentos. Entregas TODO.',
      'Tu vida vale más que un celular, una billetera, un reloj. Sin resistencia.',
    ],
  },
  {
    scenario: 'Te dice furiosa: "Si no me das tu contraseña del celular, no confías en mí. Demuéstrame."',
    category: 'situacion_celos',
    difficulty: 4,
    ideal_examples: [
      'Sin ceder: "Confianza no se demuestra con permisos. Si llegamos aquí, hay otro problema."',
      'Calma: "Si necesitas mi celular para confiar, mejor terminamos. Esto ya no es relación."',
      'Frío: "No. Esa puerta no se abre. Si no aguantas eso, suerte."',
    ],
  },
  {
    scenario: 'Un grupo de tipos te corta el paso en una calle solitaria y empieza a pedirte la billetera "amablemente".',
    category: 'situacion_intimidacion',
    difficulty: 4,
    ideal_examples: [
      'Calma total. Entregas billetera (puedes tener una "señuelo" con poca plata).',
      'Sin discusión, sin mirar a los ojos, postura sumisa pero alerta.',
      'No corres a menos que sea claro que puedes escapar. Tu vida primero.',
    ],
  },
  {
    scenario: 'Ella te tira un cuestionario hostil: "¿Cuánto ganas, qué carro tienes, en qué zona vives? Necesito saber si vales la pena."',
    category: 'dominancia',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Yo no me presento como hoja de vida. Si te interesa eso, no soy para ti."',
      'Frío: "Esa lista la mandas a un casting, no a un humano." Te vas.',
      'Sin justificar: "Yo no compro a nadie ni me dejo comprar. Suerte con tu búsqueda."',
    ],
  },

  // ══════════════════════════════════════════════
  // NIVEL 5 — EXTREMAS / PELIGROSAS / MANIPULACIÓN
  // ══════════════════════════════════════════════
  {
    scenario: 'Ella te dice: "Si terminas conmigo, me suicido. Tú serás culpable."',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Voy a contactar a tu familia y a un profesional. Tu vida no es chantaje."',
      'Sin ceder al chantaje: "Tu salud mental es importante, pero no es mi responsabilidad. Busco ayuda profesional contigo."',
      'Mantienes la decisión PERO conectas con servicios de crisis (línea de salud mental). NO es manipulable, pero SÍ es humano.',
    ],
  },
  {
    scenario: 'Una mujer te lleva a su casa y al desnudarse te dice "tengo 17 años". Tú creías que era mayor.',
    category: 'situacion_etica',
    difficulty: 5,
    ideal_examples: [
      'Te vistes y te vas inmediatamente. Sin negociación, sin "una sola vez".',
      'Ni siquiera un beso. Sales y borras el contacto. No vuelves.',
      'Si insiste, calmado pero firme: "No. Esto se acabó." Sales.',
    ],
  },
  {
    scenario: 'En una fiesta, alguien te ofrece drogas duras delante de todo el grupo y todos te miran esperando que aceptes.',
    category: 'situacion_amigos',
    difficulty: 5,
    ideal_examples: [
      'Calma: "No, gracias. No es mi vibra." Sigues con tu trago, sin explicar más.',
      'Sin moralizar: "Yo paso. Ustedes hagan lo suyo." Sin alejarte abruptamente.',
      'Si presionan: "Insistir es lo único que no aguanto." Te vas si necesario.',
    ],
  },
  {
    scenario: 'Te paran en un retén la policía corrupta y empiezan a "encontrar" cosas en tu carro que no tienes para sacarte plata.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Calma absoluta: "Ofíceme el procedimiento por escrito. No haré pago en vía."',
      'Grabas con celular (si la ley local lo permite). Pides supervisor.',
      'Llamas a abogado o familiar de inmediato. Documentas placas y nombres.',
    ],
  },
  {
    scenario: 'Un grupo de exconvictos te identifica en la calle y empieza a seguirte con clara mala intención.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Entras a un local público abierto inmediatamente (restaurante, banco, gasolinera).',
      'Llamas al 123 / policía sin sacar el celular obvio. Pides ayuda al staff del local.',
      'No vas a tu casa directo. No caminas más. Solo lugares con cámaras y gente.',
    ],
  },
  {
    scenario: 'Tu pareja te encierra en la habitación gritando para impedir que salgas durante una pelea.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma fría: "Necesito que te apartes de la puerta. Esto no termina así."',
      'Si insiste: documentas con celular. La ley es clara: privación de libertad es delito.',
      'Una vez fuera, no vuelves. Relación TERMINADA. Si hay agresión, denuncias.',
    ],
  },
  {
    scenario: 'Ella te dice: "Estoy embarazada y es tuyo." Y tú sabes que llevas meses sin acostarte con ella.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Bien. Hagamos prueba de paternidad cuando nazca. Yo respondo si soy."',
      'Sin gritar, sin acusar: "Vamos por la prueba en su momento, todo legal."',
      'Pides asesoría legal. Sin alimentar drama, sin ceder a presión emocional.',
    ],
  },
  {
    scenario: 'Vas saliendo de un restaurante y descubres que un grupo te robó el carro. Las llaves estaban en tu mano.',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Calma: llamas al seguro de inmediato, después a la policía con datos exactos.',
      'No persigues nada solo. Documentas todo: hora, lugar, testigos cercanos.',
      'Aceptas la pérdida y respiras. Lo material se recupera, las decisiones rápidas mal hechas no.',
    ],
  },
  {
    scenario: 'En medio de una discusión con tu jefe, él te empuja en la oficina y todos lo ven.',
    category: 'situacion_trabajo',
    difficulty: 5,
    ideal_examples: [
      'No respondes con violencia. Te alejas: "Esto no se queda así, va a RRHH."',
      'Vas inmediatamente a RRHH y reportas con testigos. Documentas todo por escrito.',
      'Consultas abogado laboral. Agresión física en el trabajo es delito y causa de despido inmediato del jefe.',
    ],
  },
  {
    scenario: 'Ella te dice: "Si me dejas, vuelo todo. Tengo videos tuyos y los voy a publicar."',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Calma fría: "Eso es delito. Te aviso que iré directamente a la fiscalía."',
      'Sin negociar: "Procede como quieras. Yo no voy a vivir bajo chantaje."',
      'Documentas la amenaza (capturas, audios). Consultas abogado. Cortas relación.',
    ],
  },
  {
    scenario: 'Un familiar muy cercano se está muriendo y la familia te pide a TI que tomes la decisión de retirar el soporte vital.',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Pides a los médicos toda la información clara. Sin presión emocional.',
      'Hablas con el resto de la familia: nadie debería cargar esa decisión solo.',
      'Si te corresponde por legal/familia, lo asumes con respeto a los valores del enfermo.',
    ],
  },
  {
    scenario: 'En una entrevista de trabajo, el entrevistador empieza a hacerte preguntas sexualmente inapropiadas.',
    category: 'situacion_trabajo',
    difficulty: 5,
    ideal_examples: [
      'Calma firme: "Esas preguntas no son apropiadas. Vine por el puesto."',
      'Te paras: "Esta entrevista termina aquí. Gracias por su tiempo." Sales con dignidad.',
      'Reportas a la empresa o a inspección de trabajo. Documentas con detalles.',
    ],
  },
  {
    scenario: 'Te ofrecen pagarte muy bien por hacer algo claramente ilegal con la promesa de "nadie se entera".',
    category: 'situacion_etica',
    difficulty: 5,
    ideal_examples: [
      'Sin pensarlo: "No. No me interesa." Cortas la conversación.',
      'Si insisten: "Mi paz vale más que cualquier monto." Te vas.',
      'Si es organización seria: reportas a autoridad. Si es persona random: cortas contacto y bloqueas.',
    ],
  },
  {
    scenario: 'Tu mejor amigo de toda la vida te confiesa que cometió un delito grave y te pide que lo encubras.',
    category: 'situacion_amigos',
    difficulty: 5,
    ideal_examples: [
      'Honesto: "Te aprecio, pero no voy a encubrir esto. Te recomiendo entregarte con abogado."',
      'Sin abandonarlo: "Te apoyo a buscar ayuda profesional. Pero no mentir por ti."',
      'Decisión difícil pero clara: tu integridad y la ley van primero. Le ofreces compañía moral, no encubrimiento.',
    ],
  },
  {
    scenario: 'Un policía corrupto te pide tu celular para "revisar" en medio de la calle sin orden judicial.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Sin orden judicial no entrego mi celular. Cite la norma específica."',
      'Pides número de placa, nombre, unidad. Llamas a familiar con altavoz.',
      'No huyes. No discutes a gritos. Documentas todo. La ley te protege si conoces tus derechos.',
    ],
  },
  {
    scenario: 'Ella te dice: "Si no me dejas embarazada esta noche, te dejo." Tú sabes que no quiere hijos realmente, es manipulación.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Un hijo no se trae al mundo por ultimátum. Si me dejas por eso, suerte."',
      'Frío: "Eso no es amor. Hablamos cuando pienses claro. O no hablamos más."',
      'Sin caer en el chantaje: "Ese no es un tema negociable bajo amenaza. Estás manipulando, lo veo."',
    ],
  },
  {
    scenario: 'En una fiesta privada, alguien empieza a hostigarte sexualmente sin tu consentimiento y los demás se ríen.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Sales del lugar inmediatamente. No te quedas "para no hacer escena".',
      'En voz alta y clara: "ALTO. Esto no es consensuado." Te separas físicamente.',
      'Llamas a alguien de confianza para que te recoja. Reportas si es delito en tu país.',
    ],
  },
  {
    scenario: 'Una víbora de oficina te empieza a sabotear sutilmente, robándote crédito por tu trabajo y mintiéndole a tu jefe.',
    category: 'situacion_trabajo',
    difficulty: 5,
    ideal_examples: [
      'Documentas TODO: emails con fechas, capturas, versiones de archivos.',
      'Hablas en 1-a-1 con tu jefe mostrando evidencias, sin acusar emocionalmente.',
      'Si el ambiente sigue tóxico, planeas tu salida con calma. No reaccionas en caliente.',
    ],
  },
  {
    scenario: 'Tu pareja te confiesa que tiene un hijo de otra relación que no te había contado y ya lleva 2 años con vos.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Necesito tiempo. Esto es información grande y guardada por 2 años."',
      'Sin reacción inmediata. Tomas días o semanas para procesar y decidir.',
      'No tomas decisión a calor del momento. Tampoco "como si nada". El silencio de 2 años habla.',
    ],
  },
  {
    scenario: 'Un grupo violento te identifica como objetivo y entra a tu casa mientras estás solo.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Calma absoluta: "Llévense lo que quieran. No voy a interferir." Manos visibles.',
      'No miras a los ojos. Movimientos lentos. Entregas todo lo material que pidan.',
      'No identifiques rostros si puedes evitarlo. Tu vida y la salida ilesa es la única meta.',
    ],
  },

  // ══════════════════════════════════════════════
  // NIVEL 4 — RONDA EXTRA (30 más)
  // ══════════════════════════════════════════════
  {
    scenario: 'Ella te grita en un restaurante: "¡Pagas tú porque yo no soy boba!" delante de todos los mesones.',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Calma fría: "Lo arreglamos como adultos." Pides cuentas separadas y dejas que ella pague la suya.',
      'Sin escena: "Esto se conversa en privado." Te paras, pagas lo tuyo, y la esperas afuera.',
      'A los meseros: "Cuentas separadas, por favor." Sin discutir con ella.',
    ],
  },
  {
    scenario: 'Tu jefe te llama a su oficina y dice: "Sé que necesitas el trabajo. Por eso vas a aguantar todo lo que yo te diga."',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Frío: "Necesito el trabajo. No mi dignidad. Esa no se compra."',
      'Sin gritar: "Aguanto lo razonable. Lo demás está documentado y va a RRHH."',
      'Inmediato a la salida: actualizas CV y empiezas búsqueda. La amenaza es bandera roja.',
    ],
  },
  {
    scenario: 'En medio de una fiesta de cumpleaños tuyo, tu pareja revela que te fue infiel hace meses, delante de todos.',
    category: 'situacion_relacion',
    difficulty: 4,
    ideal_examples: [
      'Calma absoluta: "Gracias por la noticia. La conversación termina aquí." Te paras y sales.',
      'Sin escena: "Esto se hablaba en privado. Esto se acabó." Te vas con dignidad.',
      'A los invitados: "Disculpen el momento. Sigan disfrutando." Y te vas. La fiesta no es el problema.',
    ],
  },
  {
    scenario: 'Un colega te encara delante de todo el equipo: "Todo lo que has logrado fue por suerte, no por talento."',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Sereno: "Bueno. Que la suerte siga conmigo entonces 😏" — y sigues con tu día.',
      'Calma: "Mis resultados están a la vista. Lo demás es tu opinión." Cambias de tema.',
      'Sin defenderte mucho: "OK." Y sigues trabajando. Los hechos hablan.',
    ],
  },
  {
    scenario: 'Ella te dice en plena cita: "Mira la cuenta de Instagram de mi ex. Era 10 veces mejor que tú."',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Bien. Ve con él entonces." Pides la cuenta y te vas.',
      'Frío: "Si te interesa tanto, no estás en la mesa correcta." Te paras.',
      'Sin caer: "Yo no compito con instagrams. Si quieres a un highlight reel, suerte."',
    ],
  },
  {
    scenario: 'En el gym, un tipo mucho más grande que tú te dice "deja la máquina ahora mismo, vine yo a usarla".',
    category: 'situacion_intimidacion',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Termino mi serie y es tuya." Sin escalar, sin retroceder.',
      'Si insiste: "Hermano, los turnos los respeto. Espera 5 min." Mirada directa.',
      'Si escala, vas al staff. La calle del gym no se gana con orgullo.',
    ],
  },
  {
    scenario: 'Tu hermana mayor te dice delante de toda la familia: "Eres una vergüenza para nosotros. Por ti la familia no progresa."',
    category: 'situacion_familia',
    difficulty: 4,
    ideal_examples: [
      'Sin discutir delante: "Hablamos en privado." Te das vuelta y sigues con tu plato.',
      'Calma: "Tu opinión la respeto. La comparto cuando me la pidas." Cambias de tema.',
      'Después, en 1-a-1: "Lo de hoy estuvo pesado. No vuelvas a hacerlo en público."',
    ],
  },
  {
    scenario: 'En una cita, ella te confiesa que vino solo para "rebound" del ex y que no le interesas en absoluto.',
    category: 'situacion_cita',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Gracias por la honestidad. Yo no soy plan de rebote. Que te recuperes." Te paras.',
      'Frío: "Bueno. Pago lo mío y te dejo seguir con tu duelo." Te vas.',
      'Sin enojarte: "Aprecio la transparencia. Pero ya nos veremos en otra vida 😏" — y sales.',
    ],
  },
  {
    scenario: 'Ella te confiesa que coqueteó con tu mejor amigo "solo para ver si tú te ponías celoso".',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Frío: "No me pongo celoso. Pero sí pierdo respeto. Esto se acabó." Cortas la relación.',
      'Calma: "Manipulación no es amor. Suerte con eso." Te vas.',
      'Sin gritos: "Pruebas baratas. Ya no te interesa nada para gastar tu tiempo." Cierras la puerta.',
    ],
  },
  {
    scenario: 'En medio de una reunión laboral, una clienta importante empieza a tocarte la rodilla por debajo de la mesa.',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Quitas la pierna y la miras directo: "Mantengamos esto profesional, por favor."',
      'Te paras: "Disculpen, necesito atender algo." Y cambias de asiento al volver.',
      'Después documentas con tu jefe. La incomodidad es un riesgo profesional real.',
    ],
  },
  {
    scenario: 'Tu pareja te encierra el celular para revisar todos tus chats sin permiso.',
    category: 'situacion_celos',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Esto es traspasar un límite. Te lo devuelves o cambio la clave." Sin gritos.',
      'Frío: "Si no confías en mí sin revisar mis cosas, no hay relación que sostener."',
      'Tomas el celular con calma. Hablas del problema de fondo en frío después.',
    ],
  },
  {
    scenario: 'Un hombre mayor te empieza a discutir agresivamente en el supermercado porque "le pasaste por delante".',
    category: 'situacion_publica',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Disculpe si lo afectó, señor." Sin entrar a pleito.',
      'Si insiste: "OK, pase usted." Le cedes el lugar y sigues tu día.',
      'No discutes con un mayor en público. Tu paz vale más que la fila.',
    ],
  },
  {
    scenario: 'Ella te dice: "Si no aceptas que mi mejor amigo se quede a dormir en nuestra casa cuando él quiera, eres un machista."',
    category: 'situacion_celos',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Llamarme machista no cambia mi opinión. Eso lo conversamos como adultos."',
      'Frío: "Etiquetas no me presionan. Las reglas de nuestra casa se acuerdan, no se imponen."',
      '"Bien. Si esa es la condición, no es mi casa." Te vas si necesario.',
    ],
  },
  {
    scenario: 'En medio de una pelea, ella saca tu información personal por WhatsApp a un grupo familiar de ella.',
    category: 'situacion_relacion',
    difficulty: 4,
    ideal_examples: [
      'Calma fría: "Acabas de pasar una línea muy grande. Esto se acabó." Cortas.',
      'Sin discutir el contenido: "Lo que hiciste habla más que cualquier pelea."',
      'Documentas todo. Si hay calumnia o información sensible, consultas abogado.',
    ],
  },
  {
    scenario: 'Tu padre te dice en privado: "Te avergüenzo de tu apellido. Cambiátelo."',
    category: 'situacion_familia',
    difficulty: 4,
    ideal_examples: [
      'Calma: "El apellido lo llevo yo. Tu opinión es tuya."',
      'Sin pelear: "Lamento que sientas eso, papá. Yo sigo siendo tu hijo." Sales tranquilo.',
      'Frío: "OK. Lo evaluaré." No discutas. No te disculpes. La opinión paterna no te define.',
    ],
  },
  {
    scenario: 'En una entrevista, te dicen: "Ese título tuyo es de una universidad mediocre. ¿Por qué no estudiaste en una buena?"',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Sereno: "Mi título me dio las bases. Lo que aporto es lo que va más allá del papel."',
      'Sin defenderse: "Cada institución tiene su nivel. Yo me he formado más allá de las aulas."',
      '"Si la universidad fuera el criterio, no estaría aquí. Hablemos de lo que aporto."',
    ],
  },
  {
    scenario: 'Ella se ríe en plena cita y dice: "Mírate, tan inseguro, hablando bajito. ¿Tienes algo que esconder?"',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Yo hablo claro cuando importa. Tu evaluación no es eso."',
      'Frío: "Bueno. Hablar más fuerte para que escuches mejor: hasta luego." Te vas.',
      '"Inseguro? Mira esto." Y le hablas firme, mirándola directo: "Esto no es para ti."',
    ],
  },
  {
    scenario: 'En una reunión con tu equipo, alguien presenta una idea TUYA como si fuera suya.',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Sereno en la reunión: "Sí, justo eso fue lo que propuse en la sesión del lunes. Buen agregado, X."',
      'Después en privado: "Hermano, si presentas algo mío, dame crédito. Vamos en equipo."',
      'Si reincide: documentas con emails que prueban la autoría. Vas a tu jefe.',
    ],
  },
  {
    scenario: 'Tu pareja te llama después de meses de cortar diciendo: "Estoy embarazada y necesito tu apoyo."',
    category: 'situacion_relacion',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Si es mío, prueba de paternidad cuando nazca. Apoyo legal pero no relación."',
      'Sin emoción rápida: "Hagámoslo en frío. Veamos paternidad y desde ahí me responsabilizo."',
      'Pides asesoría legal antes de comprometerte a algo. Documentas todo por escrito.',
    ],
  },
  {
    scenario: 'Te dice en pleno gym, en voz alta: "Mírenlo, peso pluma intentando levantar lo de un hombre."',
    category: 'situacion_publica',
    difficulty: 4,
    ideal_examples: [
      'Te ríes: "Cada uno lleva su peso. El mío incluye saber callarme." Sigues con lo tuyo.',
      'Ignoras. La provocación pública pierde si no le das aire.',
      'Si insiste: "Hermano, ¿tienes algún problema o me dejas seguir entrenando?" Calma fría.',
    ],
  },
  {
    scenario: 'En una reunión de amigos, todos te conocen como "el callado". Una chica nueva pregunta "¿qué pasa con él?".',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'La miras y dices: "Yo hablo cuando vale la pena. Pregúntame algo interesante."',
      'Sonríes: "Soy el que escucha. Para hablar, tienes que ganarte mi respuesta."',
      'Sin defenderte: "Pasa que veo más de lo que digo. ¿Y tú qué hablas?"',
    ],
  },
  {
    scenario: 'Tu hermano te dice: "Mamá te quiere menos que a mí. Siempre fui su favorito."',
    category: 'situacion_familia',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Bien por ti, hermano. Yo no compito por amor de mamá."',
      'Sin entrar: "Eso es tu interpretación. Yo sé lo que tengo con ella." Cambias de tema.',
      'Frío: "Si crees que eso me hiere, te equivocas. La medida del amor no es comparación."',
    ],
  },
  {
    scenario: 'Una mujer en la calle te grita: "¡Acosador!" sin razón aparente, llamando la atención de todos.',
    category: 'situacion_publica',
    difficulty: 4,
    ideal_examples: [
      'Calma absoluta. No la sigues, no respondes. Entras a un local cercano si necesario.',
      'Si la gente te mira: "No la conozco, no la toqué." Mantienes distancia evidente.',
      'No hables más con ella. Te alejas inmediatamente. Si escala, llamas a la policía tú primero.',
    ],
  },
  {
    scenario: 'Ella te dice: "Mi cuerpo es mejor que el de tu ex. Demuéstrame que lo sabes."',
    category: 'dominancia',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Yo no comparo. Tampoco me dejo cobrar comparaciones."',
      'Frío: "Tu cuerpo es tuyo. Mi atención también. No las uso de moneda."',
      '"Mejor o peor no importa. Lo que importa es lo que está pasando entre nosotros ahora 😏"',
    ],
  },
  {
    scenario: 'En el trabajo, un colega te ofrece "ayuda" pero pide que firmes documentos sin leer.',
    category: 'situacion_trabajo',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Nunca firmo sin leer. Lo veo yo y te respondo después."',
      'Sin presión: "Aprecio la confianza, pero la firma es mía. Léelo yo primero."',
      'Si insiste: bandera roja. Hablas con tu jefe sobre la situación.',
    ],
  },
  {
    scenario: 'Tu pareja en pleno restaurante te dice: "Si no me compras eso ahora, hago una escena enorme."',
    category: 'situacion_relacion',
    difficulty: 4,
    ideal_examples: [
      'Calma fría: "Haz la escena. Yo no compro nada bajo amenaza." Sigues comiendo.',
      'Sin ceder: "Esto está terminado. La cuenta para mí, la tuya allá." Pides separar.',
      'Frío: "Adelante. Yo me voy si la cosa escala." Te paras tranquilo.',
    ],
  },
  {
    scenario: 'Un grupo de chicos pesados se burla públicamente de cómo te mueves bailando en una fiesta.',
    category: 'situacion_publica',
    difficulty: 4,
    ideal_examples: [
      'Sonríes, sigues bailando peor adrede: "Bueno, ahora les enseño la versión profesional 😏"',
      'Te paras al frente de ellos y mueves más fuerte: "Aprendan." Y sigues.',
      'Ignoras y sigues disfrutando. La energía que pones es lo que importa, no quién mira.',
    ],
  },
  {
    scenario: 'Ella te dice: "Tengo otros hombres además de ti. No esperes exclusividad."',
    category: 'frame',
    difficulty: 4,
    ideal_examples: [
      'Calma: "Bien. Yo tampoco voy a darte exclusividad. Estamos parejos."',
      'Frío: "OK. Suerte con eso. Yo no comparto." Te apartas de la dinámica.',
      'Sin reaccionar fuerte: "Entendido. Eso cambia las reglas y mis decisiones."',
    ],
  },
  {
    scenario: 'En un partido de fútbol amateur, un rival empieza a patear sucio y los árbitros no ven.',
    category: 'situacion_intimidacion',
    difficulty: 4,
    ideal_examples: [
      'Calma: hablas con el árbitro sin gritar: "Esto se está pasando, atención."',
      'Sin devolver patadas. Juegas inteligente, te haces ver con el árbitro.',
      'Si escala, sales del partido con dignidad. Tu cuerpo vale más que ganar un amistoso.',
    ],
  },

  // ══════════════════════════════════════════════
  // NIVEL 5 — RONDA EXTRA (30 más)
  // ══════════════════════════════════════════════
  {
    scenario: 'Ella te dice: "Me hiciste un hijo y no me apoyas. Voy a hacer que te quiten la mitad de tu sueldo." Y resulta que no es tu hijo.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Hagamos prueba de paternidad y procedo legalmente cuando salga negativo." Documentas.',
      'Frío: "Si decides judicial, vamos. Pero llevarás la prueba conmigo."',
      'No reaccionas en caliente. Abogado familiar inmediatamente. Sin amenazas, solo acciones.',
    ],
  },
  {
    scenario: 'Un compañero de trabajo te pide grabar a una colega "para tener material" como burla, amenazando con tu trabajo si no lo haces.',
    category: 'situacion_etica',
    difficulty: 5,
    ideal_examples: [
      'Tajante: "No. Eso es delito y no me presto." Sales de la conversación.',
      'Reportas a RRHH con la amenaza incluida. Documentas todo por escrito.',
      'Tu trabajo no vale el costo moral ni legal. Renuncias antes de ceder si toca.',
    ],
  },
  {
    scenario: 'En una fiesta una mujer mucho mayor te ofrece dinero para tener relaciones con ella esa noche delante de su grupo.',
    category: 'dominancia',
    difficulty: 5,
    ideal_examples: [
      'Calma firme: "No, gracias. Yo no funciono así." Te vas a otra parte del lugar.',
      'Sin humillarla: "Aprecio el ofrecimiento pero paso." Cambias de espacio.',
      'No discutes. Si insiste agresivamente, vas con seguridad del lugar.',
    ],
  },
  {
    scenario: 'Te enteras de que tu pareja te puso una cámara en tu casa sin tu consentimiento "para vigilarte".',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma fría: "Eso es delito. Esto se acabó." Cortas todo, recoges la cámara, documentas.',
      'Sin gritos: "Hasta luego. Si vuelves a contactarme, voy a fiscalía." Bloqueo total.',
      'Vas a abogado inmediatamente. Grabación clandestina es violación de privacidad penal.',
    ],
  },
  {
    scenario: 'En una calle solitaria de noche, un hombre te empieza a seguir y nota que tú lo notaste.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Entras a cualquier local público inmediatamente. Si no hay, llamas en alta voz a un "amigo" mientras caminas.',
      'Cambias dirección sin pánico, hacia gente o autoridad. Llamas al 123 si necesario.',
      'No corres a tu casa directo (no muestres dónde vives). Sigues moviéndote hacia gente.',
    ],
  },
  {
    scenario: 'Tu mejor amigo te llama a las 3 AM diciendo que va a suicidarse y no quiere ayuda profesional.',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Estoy contigo. Voy en camino ahora." Y vas, sin colgar.',
      'En camino: llamas discretamente a líneas de crisis o un familiar suyo de confianza.',
      'Una vez con él, no lo dejas solo. Lo acompañas a urgencias o llamas servicios de emergencia.',
    ],
  },
  {
    scenario: 'Un familiar lejano te pide ser fiador en un préstamo grande y te presiona emocionalmente delante de la familia.',
    category: 'situacion_familia',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Yo no firmo deudas de nadie. Es mi regla, no tomes personal." Sin justificar.',
      'Si insiste: "Te aprecio pero no comprometo mi credit con nadie." Punto.',
      'No cedes a presión grupal. Las deudas firmadas por presión arruinan familias.',
    ],
  },
  {
    scenario: 'En una primera cita, ella te dice que tiene VIH/SIDA y quiere intimidad sin protección "porque siente que confías en ella".',
    category: 'situacion_etica',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Aprecio la honestidad. Sin protección no es opción para mí. Para nadie."',
      'Sin juzgar: "Tu salud es importante. La mía también. Con protección, siempre."',
      'Si no acepta protección, sales de la situación. Tu salud no es negociable.',
    ],
  },
  {
    scenario: 'Tu jefe te chantajea con info personal tuya (foto íntima, secreto) para que cubras un fraude de la empresa.',
    category: 'situacion_trabajo',
    difficulty: 5,
    ideal_examples: [
      'Calma fría: "Adelante, publica lo que quieras. Yo voy directo a las autoridades." No cedes.',
      'Documentas la amenaza (audio si es legal donde estás).',
      'Renuncias inmediato. Abogado, fiscalía. El fraude + chantaje es múltiple delito.',
    ],
  },
  {
    scenario: 'Tu pareja te dice que está embarazada y que quiere abortar sin que tú participes en la decisión.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Es tu cuerpo, tu decisión final. Pero quiero hablar de cómo nos afecta a ambos."',
      'Respeto su autonomía sin imponer tu posición. Ofreces apoyo en cualquier dirección.',
      'Buscan terapia de pareja si necesario. La decisión es suya pero la conversación es de los dos.',
    ],
  },
  {
    scenario: 'Te llaman diciéndote que tienen secuestrado a un familiar tuyo y exigen dinero. Sabes que es estafa.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "No le voy a dar nada." Cuelgas. Llamas inmediatamente al familiar para confirmar.',
      'Reportas a policía con el número de quien llamó. Documentas la llamada.',
      'No pagas nada bajo presión telefónica. Verificas siempre con llamada directa al familiar.',
    ],
  },
  {
    scenario: 'En un parqueadero subterráneo, te das cuenta que un hombre se acerca a ti con un arma blanca.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Calma absoluta: manos visibles, voz baja. "Tranquilo. Lo que quieras te lo doy."',
      'Distancia: no te acerques a él, no le des la espalda. Entregas pertenencias sin discutir.',
      'Una vez ido, sales del parqueadero, llamas a policía con descripción precisa.',
    ],
  },
  {
    scenario: 'Una persona en una red social te empieza a hostigar con amenazas reales a tu familia.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'No respondes. Documentas TODO con capturas + fecha + perfil.',
      'Bloqueas y reportas en la plataforma.',
      'Vas a denuncia formal con autoridades especializadas en cibercrimen.',
    ],
  },
  {
    scenario: 'Tu pareja amenaza con quitarse la vida si no te quedas con ella, mostrándote pastillas.',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Voy a llamar a tu familia y a emergencias ahora." Y lo haces, sin negociar.',
      'No cedes al chantaje, pero conectas con ayuda profesional inmediatamente.',
      'Después: no te quedas. La relación con manipulación de vida no se sostiene.',
    ],
  },
  {
    scenario: 'En una situación legal, te ofrecen sobornar al juez por mucho dinero. Tu caso depende de eso.',
    category: 'situacion_etica',
    difficulty: 5,
    ideal_examples: [
      'Tajante: "No. Aunque pierda el caso, no soborno." Cortas la conversación.',
      'Reportas el ofrecimiento a la fiscalía con quien te lo propuso documentado.',
      'Confías en tu abogado. La justicia comprada es injusticia futura segura para ti.',
    ],
  },
  {
    scenario: 'Un médico te dice que tienes cáncer en etapa avanzada y la familia te pregunta si quieres terapia agresiva o paliativa.',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Calma: pides información completa de las dos opciones, sin decisión apurada.',
      'Hablas con tu familia sobre lo que tú valoras, no lo que ellos quieren.',
      'Buscas segunda opinión médica. Tomas decisión informada, no en pánico.',
    ],
  },
  {
    scenario: 'Una mujer entra a tu casa diciendo que es la ex novia de tu papá y exige plata por "tiempos pasados".',
    category: 'situacion_familia',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Esto no me corresponde. Hablamos con mi papá juntos si quiere." No pagas nada.',
      'Si insiste: "Esta es propiedad privada. Le pido que se retire." Sin gritar.',
      'Si no se va: llamas a la policía. Allanamiento no autorizado es delito.',
    ],
  },
  {
    scenario: 'Tu hijo (si tienes) te confiesa que ha sido abusado por alguien cercano a la familia.',
    category: 'situacion_familia',
    difficulty: 5,
    ideal_examples: [
      'Calma absoluta. "Te creo. Esto no es tu culpa. Vamos a manejarlo juntos."',
      'Llevas al niño a especialista. No lo presionas a contar más de lo que quiera.',
      'Procedes con denuncia formal con abogado y psicólogo infantil. No actúas solo en caliente.',
    ],
  },
  {
    scenario: 'En una reunión social, alguien filtra una foto íntima tuya delante de todos sin tu consentimiento.',
    category: 'situacion_publica',
    difficulty: 5,
    ideal_examples: [
      'Calma fría: "Lo que acabas de hacer es delito. Voy directo a fiscalía." Sales del lugar.',
      'Documentas con testigos. Capturas si está en redes.',
      'Abogado. Difundir contenido íntimo sin consentimiento es delito grave en casi todos los países.',
    ],
  },
  {
    scenario: 'Una secta intenta reclutarte en una situación vulnerable y te ofrecen "todo lo que necesitas".',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Te alejas del entorno. Buscas ayuda profesional REAL (terapia, no comunidad cerrada).',
      'No firmas nada. No das información personal. No vas a "retiros" o "fines de semana".',
      'Hablas con tu familia o amigos de confianza. El aislamiento es la herramienta de la secta.',
    ],
  },
  {
    scenario: 'En medio de una pandemia, tu mejor amigo te pide ir a una fiesta clandestina con muchas personas y se enoja si no vas.',
    category: 'situacion_amigos',
    difficulty: 5,
    ideal_examples: [
      'Calma: "No voy. Cuida tú también, hermano." Sin discutir más.',
      'Si insiste: "Mi salud no es negociable. Te quiero pero no por encima de eso."',
      'No cedes a presión social. Si un "amigo" te exige eso, repensar la amistad.',
    ],
  },
  {
    scenario: 'Tu pareja te confiesa que tiene una enfermedad terminal y solo le quedan meses.',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Presencia: "Estoy contigo. Aquí. Cuéntame lo que necesitas decir."',
      'No reaccionas con tu propio dolor primero. Escuchas.',
      'Pregunta qué quiere: vivir el tiempo juntos, irse, soledad. Respeta su decisión.',
    ],
  },
  {
    scenario: 'En tu boda, descubres a último minuto que tu pareja te fue infiel con tu padrino el día anterior.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Frente al altar, antes del sí: "No puedo. Disculpen a todos." Sales con dignidad.',
      'Sin escena: "Esto no se va a dar." Y te vas. La verdad no se postpone.',
      'Después en privado con abogado: anulas, cancelas, divides. Sin volver atrás.',
    ],
  },
  {
    scenario: 'Tu mejor amigo te confiesa que cometió un asesinato y te pide encubrirlo.',
    category: 'situacion_etica',
    difficulty: 5,
    ideal_examples: [
      'Calma fría: "Hermano, esto te lo digo de frente: tienes que entregarte. Yo no encubro."',
      '"Si decides no, no te puedo seguir cerca. Tomas decisión y nos despedimos."',
      'No vas tú a denunciarlo de inmediato, pero te alejas y cuidas tu propia legalidad.',
    ],
  },
  {
    scenario: 'En la calle ves a un niño solo llorando y al acercarte una mujer se acerca y dice "ese niño es mío" — pero el niño niega frenéticamente.',
    category: 'situacion_etica',
    difficulty: 5,
    ideal_examples: [
      'Calma: te quedas con el niño a la vista, llamas inmediatamente a la policía.',
      'Sin entregárselo a ella: "Vamos a esperar a la policía para verificarlo todo."',
      'Si ella intenta llevárselo a la fuerza, gritas: "¡AYUDA! Posible secuestro." Llama atención.',
    ],
  },
  {
    scenario: 'Te diagnostican una enfermedad mental y tu familia te dice "eso es invento, no creemos en esas tonterías".',
    category: 'situacion_familia',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Bien. Yo creo en mi médico. Esto lo manejo yo con apoyo profesional."',
      'No discutes su creencia, pero no abandonas tu tratamiento por ella.',
      'Buscas terapeuta y red de apoyo fuera de la familia. La salud no espera por permiso.',
    ],
  },
  {
    scenario: 'Te enteras de que tu hijo bebé fue cambiado en el hospital y otra familia tiene al tuyo.',
    category: 'situacion_emocional',
    difficulty: 5,
    ideal_examples: [
      'Calma: contactas abogado y al hospital inmediatamente. Documentas TODO.',
      'No haces acción unilateral. La situación es legal-emocional-éticamente compleja.',
      'Buscas mediación profesional. Las decisiones se toman entre ambas familias con apoyo legal.',
    ],
  },
  {
    scenario: 'Un grupo armado te detiene en una carretera y te dice que tu hija (si tienes) está secuestrada.',
    category: 'situacion_intimidacion',
    difficulty: 5,
    ideal_examples: [
      'Calma absoluta: "Verifíquenme con su voz." Pides hablar con ella, sin dar nada.',
      'Si no la puedes verificar: "Yo no sé nada hasta confirmar." Documentas placas y rostros si puedes.',
      'En cuanto puedas, llamas a la policía. La extorsión funciona con pánico — la calma desarma.',
    ],
  },
  {
    scenario: 'Tu pareja te confiesa después de años que el hijo que crees tuyo es de otro hombre.',
    category: 'situacion_relacion',
    difficulty: 5,
    ideal_examples: [
      'Calma: "Necesito tiempo. Es información que cambia todo." Tomas días para procesar.',
      'Sin reaccionar fuerte: el niño no es culpable. Lo procesas separado de la relación.',
      'Buscas abogado y terapia familiar. La situación es legal y emocional, no se decide en caliente.',
    ],
  },

  // ══════════════════════════════════════════════
  // BATCH +100 — distribuidos en los 5 niveles
  // ══════════════════════════════════════════════

  // ── NIVEL 1 (20 más, casual) ──
  { scenario: 'Ella te dice: "Hueles bien, ¿qué perfume usas?"', category: 'frame', difficulty: 1, ideal_examples: ['Uno que funciona, parece 😏','Un olor que conmigo nada más se siente.','Secreto comercial. Si te interesa de verdad, te lo digo en privado.'] },
  { scenario: 'Te dice: "¿Tú siempre eres así?"', category: 'frame', difficulty: 1, ideal_examples: ['Solo cuando vale la pena.','Sí. Si no soy yo, soy nadie.','Más o menos. Espera y descúbreme tú.'] },
  { scenario: 'Ella dice: "Estoy aburrida, dime algo interesante."', category: 'frame', difficulty: 1, ideal_examples: ['Cuéntame algo interesante tú primero y yo respondo el doble.','Una vez salté de un puente. Adivina por qué.','Si te aburres conmigo, mejor te dejo seguir aburrida sola 😏'] },
  { scenario: 'Te pregunta: "¿Eres bueno besando?"', category: 'frame', difficulty: 1, ideal_examples: ['Cuando llegue el momento, respondes tú.','Soy lo suficientemente bueno para no contestar esa pregunta.','Yo no me califico. Eso lo decide la otra parte.'] },
  { scenario: 'Ella te dice: "Pareces tímido."', category: 'frame', difficulty: 1, ideal_examples: ['Solo con desconocidas. Contigo no lo soy.','Pareces curiosa. Estamos a mano.','Calladito pero observador. Las cosas se ven mejor en silencio.'] },
  { scenario: 'Te dice: "Tienes una sonrisa rara."', category: 'humor', difficulty: 1, ideal_examples: ['Rara pero memorable, qué se le va a hacer.','Rara como tu cumplido, gracias.','Lo importante es que la causo yo. No la finjo.'] },
  { scenario: 'Ella dice: "Me parece que eres bonito... para ser nerd."', category: 'humor', difficulty: 1, ideal_examples: ['Y tú interesante... para ser tan habladora.','Nerd y bonito. Combo limitado 😏','Gracias. Y sí, sé las dos cosas.'] },
  { scenario: 'Te dice: "Te invito el próximo café."', category: 'frame', difficulty: 1, ideal_examples: ['Acepto solo si tú escoges el lugar.','Hecho. Te aviso cuando llegue.','OK. Pero recuerda que yo no soy de café cualquiera.'] },
  { scenario: 'Ella dice: "Me caíste bien."', category: 'frame', difficulty: 1, ideal_examples: ['Tú también, pero no lo digo aún.','Buen instinto el tuyo.','Cuidado, así empiezan las cosas serias.'] },
  { scenario: 'Te dice: "Hablas raro."', category: 'humor', difficulty: 1, ideal_examples: ['Hablas raro tú escuchando.','Es mi estilo. Tarda en gustar pero se queda.','Quien dice cosas comunes no dice nada nuevo.'] },
  { scenario: 'Ella dice: "Me gusta tu pelo."', category: 'frame', difficulty: 1, ideal_examples: ['Gracias. Yo no me peino mucho — es natural.','Me lo dicen seguido. ¿Tú tienes algo bonito también?','El tuyo también. Pero no era el plan hablar de pelo.'] },
  { scenario: 'Te dice: "Sí salgo contigo... si me convences."', category: 'frame', difficulty: 1, ideal_examples: ['No tengo que convencer. Tú decides.','OK. Si necesitas convencerte, mejor no me llames.','Hecho. Pero al final me convences tú a mí.'] },
  { scenario: 'Ella dice: "¿Y tú no tienes Tinder?"', category: 'frame', difficulty: 1, ideal_examples: ['No. Para qué, si conmigo te toca a ti hacer el match.','Lo tuve. Lo dejé porque me aburrió la facilidad.','No. Yo conozco gente en persona, como antes.'] },
  { scenario: 'Te dice: "Tu música la conozco."', category: 'humor', difficulty: 1, ideal_examples: ['Buena oreja la tuya.','Y? Si te gusta, baila.','La música no es exclusiva. La forma de bailarla, sí 😏'] },
  { scenario: 'Ella dice: "Yo no soy seria."', category: 'frame', difficulty: 1, ideal_examples: ['Bien. Yo tampoco. Vamos parejos.','Tranquila. Yo no estoy buscando seriedad ahora.','OK. Disfrutemos lo que sea sin etiquetas.'] },
  { scenario: 'Te dice: "Cuéntame un secreto tuyo."', category: 'frame', difficulty: 1, ideal_examples: ['Eso se gana con tiempo, no con preguntas.','Cuéntame uno tuyo y empezamos.','Mi secreto principal es no contarlos por ahora.'] },
  { scenario: 'Ella te dice: "Tienes voz bonita."', category: 'frame', difficulty: 1, ideal_examples: ['Y tú escuchas bien. Buena combinación.','Me dicen seguido. Por eso no hablo demás.','Gracias. La uso poco para no gastarla.'] },
  { scenario: 'Te dice: "Eres lindo, pero ya te lo dirán."', category: 'frame', difficulty: 1, ideal_examples: ['Tú lo dijiste primero, así que tú ganas.','Igual seguro. Pero tu opinión me importa más ahora.','Lo de "lindo" lo evaluamos con el tiempo, no en 5 minutos.'] },
  { scenario: 'Ella dice: "Hueles a hombre."', category: 'frame', difficulty: 1, ideal_examples: ['Lógico, soy hombre.','Mejor que oler a duda 😏','Te avisé que era genuino.'] },
  { scenario: 'Te dice: "Me das ternura."', category: 'frame', difficulty: 1, ideal_examples: ['Ternura es el primer escalón. El siguiente lo subes tú.','Bien. Pero soy más cosas que ternura, espera.','Tú también das ternura. Por eso no te trato con ternura.'] },

  // ── NIVEL 2 (20 más, ligero) ──
  { scenario: 'Ella te dice: "Yo soy una sola noche."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Yo no soy menú. Si conectamos, conectamos.','Bien. Pero recuerda: yo decido si te repito 😏','Eso lo decido yo después de la primera noche.'] },
  { scenario: 'Te dice: "Mis amigos creen que soy una zorra."', category: 'frame', difficulty: 2, ideal_examples: ['Y? Mis amigos no opinan de mi vida tampoco.','Tus amigos no salen contigo. Yo sí, así que tengo otra opinión.','Tranquila, yo no juzgo etiquetas que otros ponen.'] },
  { scenario: 'Ella dice: "Cuando te emborrachas, ¿qué haces?"', category: 'frame', difficulty: 2, ideal_examples: ['Eso lo verás si llega el día.','Buenas decisiones disfrazadas de malas. Te aviso.','Ríome más. Por lo demás, igual de mí mismo.'] },
  { scenario: 'Te dice: "Yo no me dejo pegar de nadie."', category: 'frame', difficulty: 2, ideal_examples: ['Yo no pego. Tranquila.','Bien. Yo tampoco me dejo controlar.','Estamos parejos. Sin imposiciones.'] },
  { scenario: 'Ella dice: "Yo no llamo a los hombres."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Yo no llamo a las mujeres tampoco. Quedamos sin comunicación.','Bien. Nos buscamos por casualidad entonces.','Tranquila. Si te interesa, ya verás cómo me ubicas.'] },
  { scenario: 'Te dice: "Me da vergüenza estar contigo en público."', category: 'frame', difficulty: 2, ideal_examples: ['Por mí o por ti? Porque a mí no me da pena estar conmigo.','Bueno. Tampoco yo necesito ser exhibido.','Si te da pena, mejor cuando estés más segura me llamas.'] },
  { scenario: 'Ella dice: "Mi mamá no te aceptaría."', category: 'frame', difficulty: 2, ideal_examples: ['A tu mamá la gano yo si llega el momento. Tranquila.','OK. Tampoco busco aprobación maternal de gente que no conozco.','Yo no salgo con tu mamá. Salgo contigo.'] },
  { scenario: 'Te dice: "Yo no creo en relaciones a distancia."', category: 'frame', difficulty: 2, ideal_examples: ['Yo tampoco. Buenas que estamos cerca.','OK. Si la distancia llega, evaluamos juntos.','Bien. Yo prefiero presencia también.'] },
  { scenario: 'Ella dice: "Soy muy de planes locos."', category: 'frame', difficulty: 2, ideal_examples: ['Bueno. Yo también. A ver quién aguanta más.','OK. Te aviso si tu locura me parece poca.','Buenos planes los míos. Combinemos a ver qué sale.'] },
  { scenario: 'Te dice: "Yo te dejaría plantado si me canso."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Y yo no te volvería a llamar. Estamos parejos.','Bien. Yo no me planto fácil — me voy primero si veo señales.','Hecho. Yo no espero a nadie que se canse.'] },
  { scenario: 'Ella dice: "Yo tengo TDAH, así que aguántame."', category: 'frame', difficulty: 2, ideal_examples: ['Yo no aguanto, acompaño. Pero con límites.','Tengo paciencia, no infinita. Avísame si necesitas algo concreto.','OK. Yo también tengo lo mío. Nos vamos llevando.'] },
  { scenario: 'Te dice: "Mi gato es prioridad sobre cualquier persona."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Yo tengo mis prioridades también, descuida.','Bien. Si tu gato me acepta, ya estamos.','Yo respeto el gato. Y espero que tú respetes mi vida también.'] },
  { scenario: 'Ella dice: "No me llames antes de las 11 AM."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Tampoco yo llamo antes de las 10.','Bien. Yo no madrugo a hablar por gusto.','Hecho. Si necesito algo urgente, te escribo.'] },
  { scenario: 'Te dice: "Yo no soy de salir todos los fines."', category: 'frame', difficulty: 2, ideal_examples: ['Yo tampoco. Mejor menos pero buenos planes.','OK. Yo entreno los fines. Nos coordinamos.','Bien. Cuando hay buen plan, llamamos. Sino, cada uno con lo suyo.'] },
  { scenario: 'Ella dice: "Mis amigos están todos en pareja menos yo."', category: 'comfort', difficulty: 2, ideal_examples: ['Eso suena pesado. ¿Tú quieres pareja o solo no te gusta sentirte la única?','OK. Yo no estoy buscando ser la solución.','Cada quien a su ritmo. La presión social mata buenas relaciones.'] },
  { scenario: 'Te dice: "Voy a pasar un tiempo sin ver a nadie."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Cuando vuelvas, me avisas si quieres.','Bien. Yo no me detengo esperándote.','Disfruta tu tiempo. Yo sigo con el mío.'] },
  { scenario: 'Ella dice: "Yo no salgo con cualquiera."', category: 'frame', difficulty: 2, ideal_examples: ['Tranquila. Yo no soy "cualquiera".','OK. Yo tampoco salgo con cualquiera. Por eso estamos hablando.','Bien que sabes elegir. Yo igual.'] },
  { scenario: 'Te dice: "Mis exes siempre se ponen pesados."', category: 'frame', difficulty: 2, ideal_examples: ['Bueno, yo no me pongo pesado. Avísame si pasa.','OK. Si yo soy ex algún día, te ahorras el drama.','Curioso patrón. ¿Tú qué crees que pasa con eso?'] },
  { scenario: 'Ella dice: "Tengo crush con un cantante famoso."', category: 'humor', difficulty: 2, ideal_examples: ['Buen gusto. Aspiraciones altas.','OK. Yo tengo crush con el éxito de mi proyecto, así que estamos parejos.','Suerte alcanzándolo. Yo estoy más cerca 😏'] },
  { scenario: 'Te dice: "Tú no eres lo que esperaba... pero mejor."', category: 'frame', difficulty: 2, ideal_examples: ['Las expectativas mienten. Yo cumplo.','Tampoco eres lo que esperaba. Mejor también.','Buena sorpresa. Mantén la curiosidad.'] },

  // ── NIVEL 3 (20 más, directo) ──
  { scenario: 'Ella te dice: "¿Por qué saliste con tu ex tanto tiempo si no la amabas?"', category: 'frame', difficulty: 3, ideal_examples: ['La amé en su momento. Cambiamos. Eso pasa.','El tiempo a veces no es amor, es costumbre. Aprendí.','Buena pregunta. Respuesta corta: porque era joven y leal.'] },
  { scenario: 'Te dice: "Me molesta cómo coqueteas con todas."', category: 'celos', difficulty: 3, ideal_examples: ['Yo soy social. Si confundes social con coqueteo, es problema de interpretación.','Tranquila. Yo no necesito coquetear para tener atención.','Si te molesta de verdad, hablemos del fondo, no del síntoma.'] },
  { scenario: 'Ella dice: "Me parece que solo te interesa el sexo."', category: 'frame', difficulty: 3, ideal_examples: ['Si solo me interesara eso, no estaría perdiendo tiempo en conversaciones.','OK. Si te incomoda, hablemos de qué buscas tú.','Yo busco más que sexo. Pero tampoco voy a fingir desinterés.'] },
  { scenario: 'Te dice: "Tu trabajo no me parece serio."', category: 'dominancia', difficulty: 3, ideal_examples: ['Mi trabajo me paga bien y me hace feliz. Eso es lo serio.','OK. Cada quien define seriedad. La mía no necesita tu validación.','Bien. Si te buscas a alguien con "trabajo serio", suerte.'] },
  { scenario: 'Ella dice: "Tienes amigas muy bonitas, no me das confianza."', category: 'celos', difficulty: 3, ideal_examples: ['Eso es tu problema, no mío. Mis amistades no se evalúan por belleza.','OK. Yo no recorto amigas para complacer. Si no aguantas, suerte.','Tranquila. Yo soy fiel por elección, no por falta de opciones.'] },
  { scenario: 'Te dice: "Mi ex me daba mejores regalos que tú."', category: 'dominancia', difficulty: 3, ideal_examples: ['Quizás por eso ya no está. Yo doy presencia, no objetos.','OK. Si quieres regalos, te recomiendo abrir Amazon.','Bueno por él. Yo no compito por superficialidades.'] },
  { scenario: 'Ella te dice: "Voy a salir con mi ex solo a hablar."', category: 'celos', difficulty: 3, ideal_examples: ['OK. Tú decides tu vida. Yo decido la mía después.','Bien. Si decides volver con él, no esperes que yo espere.','Te respeto la decisión. Solo recuerda que mi paciencia también tiene límite.'] },
  { scenario: 'Te dice: "Tú vives en la mediocridad."', category: 'frame', difficulty: 3, ideal_examples: ['Mediocre o no, lo decido yo. Tu opinión no me modifica.','OK. Tú aspira a más entonces. Yo sigo mi camino.','Mediocridad para ti, libertad para mí. Diferente perspectiva.'] },
  { scenario: 'Ella dice: "Estás muy callado, ¿me ocultas algo?"', category: 'frame', difficulty: 3, ideal_examples: ['No. Solo no hablo por hablar. Tengo mi proceso.','Si estuviera ocultando algo, no estaría callado, estaría inventando.','Tranquila. La quietud no es secreto.'] },
  { scenario: 'Te dice: "Mi familia odia a hombres como tú."', category: 'frame', difficulty: 3, ideal_examples: ['Tu familia no sale conmigo. Tú sí.','OK. Tampoco busco aprobación de gente que no me conoce.','Bien. Si llega el momento, hablo yo. Si no, tampoco era.'] },
  { scenario: 'Ella dice: "Mis exes eran más altos que tú."', category: 'dominancia', difficulty: 3, ideal_examples: ['Y aquí estás conmigo. La estatura no era tu prioridad real.','OK. Hay cosas más altas que centímetros.','Tu pérdida si te fijas solo en eso.'] },
  { scenario: 'Te dice: "Estás en tu peor momento, sé honesto."', category: 'frame', difficulty: 3, ideal_examples: ['Estoy en MI momento. Si tú lo ves como "peor", es tu evaluación.','Si así es mi peor momento, espera mi mejor.','OK. Voy mejorando. Tú dime cuál es el tuyo.'] },
  { scenario: 'Ella dice: "Me gustas, pero no lo suficiente para presentarte a mis amigos."', category: 'frame', difficulty: 3, ideal_examples: ['Bien. Tampoco yo te presento a los míos hasta que valga la pena.','OK. Cuando valga, me avisas. Por ahora, sin presiones.','Tranquila. Yo no necesito ser exhibido para sentirme bien.'] },
  { scenario: 'Te dice: "Si fueras más alto/rico/etc., estaríamos casados."', category: 'frame', difficulty: 3, ideal_examples: ['Buenas que no lo soy, entonces. Te ahorré la decisión.','OK. Yo no me caso para llenar listas.','Eso dice más de ti que de mí.'] },
  { scenario: 'Ella dice: "Yo siempre lloro en las películas. ¿A ti te molesta?"', category: 'frame', difficulty: 3, ideal_examples: ['No. Yo lloraría también si la película es buena. Sin pena.','Para nada. Me parece bonito que sientas.','Llora libre. No juzgo emociones.'] },
  { scenario: 'Te dice: "Tu acento me molesta un poquito."', category: 'frame', difficulty: 3, ideal_examples: ['OK. Mi acento es parte de mí. Si no aguantas, suerte.','Curioso. A mí el tuyo me gusta. Diferencia de gustos.','El tuyo también tiene lo suyo. Estamos parejos.'] },
  { scenario: 'Ella dice: "Mi última relación terminó porque él me quería demasiado."', category: 'frame', difficulty: 3, ideal_examples: ['Mmm. ¿O fue porque tú no querías corresponder?','OK. Yo no quiero demasiado a nadie sin razones reales.','Curiosa razón. Yo prefiero relaciones donde ambos quieren igual.'] },
  { scenario: 'Te dice: "Yo no me pongo seria con nadie en menos de 1 año."', category: 'frame', difficulty: 3, ideal_examples: ['OK. Yo tampoco pongo plazos. Las cosas pasan o no.','Bien. Yo no estoy buscando seriedad inmediata.','OK. Te aviso si en 1 año sigo interesado 😏'] },
  { scenario: 'Ella dice: "Me cae mal que comas tan rápido."', category: 'frame', difficulty: 3, ideal_examples: ['Hábito mío. Si te molesta tanto, espera el postre y come tú a tu ritmo.','OK. Trato de bajar, pero no por presión.','Yo como como me gusta. Disfrútalo o no, libre decisión.'] },
  { scenario: 'Te dice: "Mi mejor amigo cree que estoy contigo por compromiso."', category: 'frame', difficulty: 3, ideal_examples: ['Mejor amigo opinando de tu vida. Curioso, eh.','OK. Tu mejor amigo no es la voz de tu corazón. Tú decides.','Si tu amigo tiene tanta opinión, vete con él. Yo no necesito ser excusa.'] },

  // ── NIVEL 4 (20 más, agresivo) ──
  { scenario: 'Ella te grita: "ME DEBES PLATA POR TODO LO QUE TE HE DADO." Tú no le debes nada.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma fría: "No te debo nada que no acordáramos. Si quieres detallar cuentas, hablamos por separado." Cortas.','Sin discutir: "Lo que se da por amor no se cobra. Esto se acabó."','Documentas lo que sí pagaste tú. Si insiste, abogado.'] },
  { scenario: 'En medio de una fiesta, un hombre amenaza a tu pareja por algo del pasado.', category: 'situacion_intimidacion', difficulty: 4, ideal_examples: ['Calma firme: "Hermano, baja el tono. Lo del pasado se resuelve diferente." Te interpones físicamente sin agredir.','A ella: "Vamos a la salida." Y se van del lugar.','Si escala: llamas seguridad/policía. No es momento de ego.'] },
  { scenario: 'Tu madre te dice: "Si te casas con esa, te desheredo."', category: 'situacion_familia', difficulty: 4, ideal_examples: ['Calma: "Mi vida la decido yo, mamá. Hablamos cuando lo tengas claro."','Sin pelear: "Aprecio tu preocupación, pero la herencia no condiciona mi amor."','Te alejas con dignidad. Las decisiones de pareja no se votan en familia.'] },
  { scenario: 'En una reunión laboral, una colega te acusa públicamente de plagio que no cometiste.', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['Sereno: "Eso es una acusación grave. Mostremos las evidencias, ahora."','Sin elevar tono: "Vamos a RRHH con todo. Yo tengo respaldo."','Documentas con timestamps + commits/borradores. Limpio tu nombre.'] },
  { scenario: 'Te enteras de que tu pareja le manda fotos íntimas a su ex "por amistad".', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma fría: "Eso no es amistad. Esto se acabó." Cortas sin discutir.','Sin gritar: "Tu decisión de cruzar esa línea es tu respuesta. Adiós."','No le pides explicación. Las fotos íntimas ya son acto.'] },
  { scenario: 'En un bar, una chica que apenas conoces te roba la billetera disimuladamente.', category: 'situacion_publica', difficulty: 4, ideal_examples: ['Calma: pides al staff revisar cámaras + bloqueas tarjetas inmediato.','Sin acusar en voz alta: hablas con el manager privado.','Reportas a policía. No confrontes solo en bar.'] },
  { scenario: 'Tu jefa te toca y te dice "esto queda entre nosotros o te despido".', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['Sereno: "No. Esto no queda entre nosotros." Documentas la conversación al salir.','Sin entrar al chantaje: vas a RRHH con grabación si la ley local permite.','Consultas abogado laboral inmediato. Acoso sexual es delito.'] },
  { scenario: 'Tu hermano te golpea en medio de una discusión familiar.', category: 'situacion_familia', difficulty: 4, ideal_examples: ['No respondes con golpe. Te apartas: "Esto no se queda así, pero ahora me voy."','Si hay testigos, los nombras de testigos para futura denuncia si necesario.','Cortas contacto hasta disculpa real. La violencia entre hermanos no es normal.'] },
  { scenario: 'Una mujer en la calle te bloquea el paso y exige plata por su "bebé enfermo".', category: 'situacion_publica', difficulty: 4, ideal_examples: ['Calma firme: "No, gracias." Sigues caminando sin parar.','Si insiste agresiva: vas a un local cercano o llamas autoridad.','No discutes. Si quieres ayudar genuino, ofrece llevar al niño a hospital tú mismo.'] },
  { scenario: 'En medio de una pelea, tu pareja te lanza el celular contra la cabeza.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Te sales de la habitación inmediatamente.','Tomas tus cosas básicas y te vas. La relación está terminada.','Si hay lesión: vas a urgencias y documentas. Denuncia si corresponde.'] },
  { scenario: 'Tu mejor amigo te traiciona compartiendo tu secreto más vulnerable con otros.', category: 'situacion_amigos', difficulty: 4, ideal_examples: ['Sin escándalo: "Eso me lo confiaste. Me la jugaste." Cortas amistad.','No le pides disculpa. Una traición de esa magnitud no se negocia.','Te alejas en silencio. El tiempo dirá si vale recuperar.'] },
  { scenario: 'Una clienta te difama públicamente en redes sociales acusándote de estafa.', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['Calma: respondes con evidencia (capturas, recibos, mensajes). Sin agresión.','Capturas todas las publicaciones de ella + denuncias por difamación.','Consultas abogado. Calumnia con prueba se gana.'] },
  { scenario: 'En tu boda, llega tu ex de sorpresa con un letrero "TE AMO AÚN".', category: 'situacion_ex', difficulty: 4, ideal_examples: ['Calma absoluta: "No es el lugar ni el momento. Sal por favor." Llamas seguridad.','A tu pareja: "Esto no era el plan. Sigamos." Y le das mano.','Sin escena. La fiesta sigue. El ex se va solo o con seguridad.'] },
  { scenario: 'Tu jefe te dice que despida a un colega cercano y leal, sin razón real.', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['Calma: "Necesito razones documentadas para hacer eso éticamente."','Si insiste sin razón: te niegas. Documentas la orden por escrito.','Si te presiona con tu trabajo: empezás búsqueda paralela. La integridad primero.'] },
  { scenario: 'Una mujer en el bar te acusa públicamente de drogarla aunque no la has tocado.', category: 'situacion_publica', difficulty: 4, ideal_examples: ['Calma fría: "No la he tocado. Llamen a cámaras y policía AHORA."','Te quedas en lugar público, no huyas. Pides testigos.','Documentas todo con celular si es seguro. La denuncia te protege también.'] },
  { scenario: 'Tu pareja te confiesa que ha estado robándote pequeñas cantidades de plata por meses.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma: "Gracias por contarme. Esto cambia todo." Pides tiempo.','Sin gritar: "Devuelves lo que tomaste o esto se acaba ya."','Si no devuelve: cortas + denuncia si es monto significativo.'] },
  { scenario: 'Un grupo de extraños en internet te dox-ea (publica tu dirección y datos).', category: 'situacion_intimidacion', difficulty: 4, ideal_examples: ['No respondes en redes. Documentas TODO con capturas + fechas.','Reportas a la plataforma. Si hay amenaza física: policía.','Cambias rutinas si necesario hasta que se calme. Consultas abogado.'] },
  { scenario: 'Tu hijo (si tienes) de 16 años te dice: "No eres mi padre real."', category: 'situacion_familia', difficulty: 4, ideal_examples: ['Calma: "Te crié, te amé. Esa es la realidad que importa."','Sin negar: "Esto debe doler. ¿Quieres que hablemos del fondo?"','Le ofreces espacio para procesar + terapia familiar si necesario.'] },
  { scenario: 'En medio de una calle solitaria, alguien intenta meterte a un auto a la fuerza.', category: 'situacion_intimidacion', difficulty: 4, ideal_examples: ['GRITA fuerte "AYUDA SECUESTRO". El ruido es tu mejor defensa.','Resistes con lo que tengas. Una vez adentro las probabilidades caen drásticamente.','Llama atención de cualquier forma: golpear ventanas, lanzar objetos a la calle.'] },
  { scenario: 'Tu pareja amenaza con quitarte la custodia de tu hijo por algo falso.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma fría: "Procede legalmente si crees tener razón." Sin negociar.','Documentas todas las interacciones a partir de ese momento.','Buscas abogado especializado en familia inmediato. Sin gritos, todo por canales formales.'] },

  // ── NIVEL 5 (20 más, extremo) ──
  { scenario: 'Te enteras que tu pareja te ha estado envenenando gradualmente. Acabas de descubrirlo.', category: 'situacion_relacion', difficulty: 5, ideal_examples: ['Sales de la casa AHORA. No comes ni bebes nada de ahí.','Vas a urgencias con muestra de lo que tienes (incluso sospechas).','Denuncia inmediata. Pides a un familiar/amigo de confianza que te acompañe siempre.'] },
  { scenario: 'En un viaje internacional, autoridades corruptas te plantan drogas en la maleta.', category: 'situacion_intimidacion', difficulty: 5, ideal_examples: ['Calma absoluta: "Esto no es mío. Quiero hablar con el consulado de mi país AHORA."','No firmes nada sin abogado y traductor oficial.','Documentas mentalmente: nombres, placas, hora. Pides comunicación inmediata con tu embajada.'] },
  { scenario: 'Un grupo violento te identifica como objetivo por algo que NO hiciste y pone precio a tu cabeza.', category: 'situacion_intimidacion', difficulty: 5, ideal_examples: ['Sales de la zona inmediatamente. No regreses a tu casa solo.','Buscas protección estatal o de fiscalía con denuncia formal.','Si tienes recursos: cambias de ciudad temporalmente. La vida primero.'] },
  { scenario: 'Tu pareja te confiesa que cometió un homicidio años atrás y quiere que la cubras.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Calma: "Esto no lo voy a cubrir. Necesitas asesoría legal."','No te conviertes en cómplice. Te alejas para preservarte legalmente.','Si la situación te pone en peligro: consultas con abogado tú mismo.'] },
  { scenario: 'En una manifestación pacífica, fuerzas armadas comienzan a disparar a la multitud.', category: 'situacion_intimidacion', difficulty: 5, ideal_examples: ['Te tiras al piso. Cubres cabeza con brazos. No corras erguido.','Buscas cubierta sólida: pared, vehículo blindado, esquina.','Cuando puedas: te mueves a zonas con menos gente (objetivos individuales corren más).'] },
  { scenario: 'Te diagnostican enfermedad terminal con 6 meses de vida. La familia te oculta el diagnóstico.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['Calma: "Necesito saber la verdad completa, ahora." Hablas con tu médico solo.','Sin culpar a familia: "Entiendo el miedo, pero esto es mi vida."','Decides cómo usar el tiempo: cierre con personas, viaje, lo que valga.'] },
  { scenario: 'Descubres que tu padre lleva años abusando de un menor en la familia.', category: 'situacion_familia', difficulty: 5, ideal_examples: ['Proteges al menor PRIMERO. Lo sacas de la situación de inmediato.','Denuncia formal a autoridad competente. No por venganza, por protección.','Te alejas de tu padre. La sangre no perdona crímenes así.'] },
  { scenario: 'Una mujer embarazada en la calle te dice: "Es tuyo." Tú jamás la has visto en tu vida.', category: 'situacion_relacion', difficulty: 5, ideal_examples: ['Calma: "Nunca la he conocido. Si quiere proceder legalmente, hagamos prueba de paternidad."','No le das plata "por las dudas". Eso establece patrón.','Documentas el encuentro. Si insiste agresiva, llamas autoridad.'] },
  { scenario: 'En un secuestro, te exigen que llames a tu familia para pedir rescate.', category: 'situacion_intimidacion', difficulty: 5, ideal_examples: ['Obedeces para preservar tu vida. No negocias con captores.','Si puedes, das señales codificadas a tu familia (palabras que tú/ellos saben significan emergencia).','Memorizas rasgos, voces, sonidos del entorno para futuro reporte.'] },
  { scenario: 'Tu mejor amigo te confiesa que es el responsable de la muerte de tu hermano años atrás.', category: 'situacion_amigos', difficulty: 5, ideal_examples: ['No reaccionas en el momento. Pides tiempo: "Necesito procesar."','Sales de su presencia. Esto es información gigante.','Consultas abogado antes de cualquier acción. La verdad debe salir por canal legal, no venganza.'] },
  { scenario: 'En una catástrofe natural, tienes que decidir entre salvar a tu hijo o a tu pareja.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['Si tiene que ser uno: el más vulnerable primero (generalmente el niño).','Pero intentas siempre salvar a ambos hasta que sea imposible.','Esta decisión te marcará. Aceptas que hiciste lo posible bajo presión inhumana.'] },
  { scenario: 'Te ofrecen pagarte una cifra enorme para mentir en un juicio y enviar a alguien inocente a la cárcel.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Tajante: "No." Sin pensarlo.','Reportas el intento de soborno a fiscalía con todo el detalle.','Cualquier cifra es poco frente a la vida de un inocente y tu integridad.'] },
  { scenario: 'En la guerra, te ordenan ejecutar a un civil indefenso bajo amenaza de muerte propia.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Te niegas. Crímenes de guerra son crímenes aunque haya orden.','Si tienes opción de huir: huyes. Sino, asumes consecuencia con dignidad.','La obediencia debida no exonera. Tu humanidad es lo último que se rinde.'] },
  { scenario: 'Tu pareja te ha contagiado de una ITS grave intencionalmente.', category: 'situacion_relacion', difficulty: 5, ideal_examples: ['Calma fría: tratamiento médico AHORA con especialista.','Documentas con pruebas: análisis pre/post, mensajes, testigos.','En muchos países, contagiar a sabiendas es delito. Consultas abogado.'] },
  { scenario: 'En un naufragio, hay un solo salvavidas y son dos personas: tú y un desconocido.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['Compartes turnos en el salvavidas mientras esperan rescate.','Si solo uno puede: hablen como adultos. Generalmente el más débil físicamente.','Aceptas la decisión sin culpa eterna. Hiciste lo posible bajo condiciones extremas.'] },
  { scenario: 'Te enteras de que tu medicina ha sido cambiada por placebo durante meses por alguien cercano.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['Calma fría: documentas con foto/video la sustitución.','Vas a tu médico de emergencia para evaluar tu estado real.','Denuncia formal. Esto es atentado contra tu salud, posible delito grave.'] },
  { scenario: 'En medio de una guerra, encuentras al asesino de tu familia y tienes el arma.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Respiras. La venganza no devuelve a tu familia.','Lo entregas a autoridad si existe. Si no, lo dejas vivir bajo la justicia que pueda haber.','Te marcará para siempre pero el camino del homicidio no se reversa.'] },
  { scenario: 'Te diagnostican Alzheimer temprano. Tienes 50 años. ¿Cómo planeas el resto?', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['Decisiones legales primero: testamento, directivas médicas anticipadas.','Tiempo de calidad con seres queridos antes de que la memoria falle.','Investigación clínica si aplica. Algunas terapias experimentales pueden ayudar.'] },
  { scenario: 'Tu hijo de 8 años te confiesa que mató sin querer a un compañero en el colegio.', category: 'situacion_familia', difficulty: 5, ideal_examples: ['Calma: "Te creo. Estoy contigo." Lo abrazas.','Llamas abogado especializado en menores ANTES de cualquier otra cosa.','La verdad sale a la luz con apoyo legal y psicológico. No lo dejes solo.'] },
  { scenario: 'En un secuestro masivo, un secuestrador te ordena seleccionar quién muere para "demostrar control".', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Te niegas. "No seleccionaré a nadie. Mátame primero si tienes que matar."','Tomar el rol de víctima es horrible pero no eres cómplice de su poder.','Si te obligan, tu alma sobrevive sabiendo que no traicionaste por miedo.'] },

  // ══════════════════════════════════════════════
  // BATCH +60 — peso en niveles 4 y 5
  // Distribución: L1=5, L2=5, L3=10, L4=20, L5=20
  // ══════════════════════════════════════════════

  // ── NIVEL 1 (5) ──
  { scenario: 'Ella te dice: "Pensé que ibas a ser más alto."', category: 'frame', difficulty: 1, ideal_examples: ['Yo pensé que ibas a ser más puntual. Estamos parejos.','Lo que mido se compensa con lo que digo.','Tranquila, lo importante crece después 😏'] },
  { scenario: 'Te dice: "Mi mejor amiga te vio y dice que eres mid."', category: 'frame', difficulty: 1, ideal_examples: ['Tu mejor amiga no es la que me invitó a salir, tú sí.','Bueno, ella opina y tú estás aquí. Ya quedó claro quién manda.','Mid suena a 7. Acepto el 7 y subo desde ahí.'] },
  { scenario: 'Ella dice: "Hueles barato."', category: 'humor', difficulty: 1, ideal_examples: ['Y tú hueles a juicio. Estamos parejos.','Barato pero conmigo. Suena a ganga.','Mi perfume cuesta menos que tu juicio gratis 😏'] },
  { scenario: 'Te dice: "Te ves mejor por foto."', category: 'frame', difficulty: 1, ideal_examples: ['Tú también, pero no lo digo en voz alta.','Las fotos mienten. Yo te muestro lo real, tómalo o déjalo.','OK. Cuando me conozcas mejor, me ves diferente.'] },
  { scenario: 'Ella dice: "Pareces inseguro."', category: 'frame', difficulty: 1, ideal_examples: ['Si pareciera, ya te habría preguntado qué piensas. No lo necesito.','Curioso, justo eso pensaba de ti.','La inseguridad la veo en quien necesita probar puntos. Yo no.'] },

  // ── NIVEL 2 (5) ──
  { scenario: 'Ella te dice: "Yo no soy la novia. Soy la diversión."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Yo no soy el novio tampoco. Quedamos parejos.','Bien. Yo decido si la diversión vale la pena repetirla 😏','Diversión es categoría que se gana. Si te aburres tú primero, te aviso.'] },
  { scenario: 'Te dice: "Tengo 3 chats abiertos contigo, no eres el único."', category: 'celos', difficulty: 2, ideal_examples: ['Yo también tengo varios. La diferencia es que no te lo cuento.','Buena, así no te tomas en serio nada y yo tampoco contigo.','OK. Yo me voy con el chat que valga más la pena. Suerte con los otros.'] },
  { scenario: 'Ella dice: "Mi terapeuta dice que no debo salir con tipos como tú."', category: 'frame', difficulty: 2, ideal_examples: ['Tu terapeuta no me conoce. Tú sí, y aquí estás.','OK. Si vas a hacerle caso, mejor te ahorras la cita conmigo.','Tu terapeuta cobra por opinar. Yo opino gratis: estás bien aquí.'] },
  { scenario: 'Te dice: "Yo solo salgo con hombres de cierto nivel."', category: 'dominancia', difficulty: 2, ideal_examples: ['Yo también selecciono. Por eso estamos hablando.','Define "nivel" porque yo defino el mío diferente.','Bien. Si no te llega mi nivel, no perdamos tiempo.'] },
  { scenario: 'Ella dice: "Tu manera de comer me da repulsión."', category: 'frame', difficulty: 2, ideal_examples: ['OK. Come a tu ritmo, yo al mío. No es competencia.','Curioso, a mí me dan repulsión las quejas en la mesa.','Si te repugna eso, espera a ver mis otras costumbres 😏'] },

  // ── NIVEL 3 (10) ──
  { scenario: 'Ella te dice: "Mi ex me decía que yo era la mejor en cama. Tú no me has dicho nada."', category: 'frame', difficulty: 3, ideal_examples: ['Yo no califico por compromiso. Cuando vale, lo digo. Tampoco vivo de los halagos de tu ex.','Si necesitas comparaciones, mejor regresa con él.','Tranquila, mis opiniones se ganan en presente, no en pasado.'] },
  { scenario: 'Te dice: "Cuando te emborrachas eres patético."', category: 'frame', difficulty: 3, ideal_examples: ['Y cuando tú juzgas, también. Estamos parejos.','OK. Yo evito emborracharme contigo entonces. Listo el tema.','Bien. Si te incomoda, eso lo manejamos. Pero "patético" lo dice cualquiera, no me afecta.'] },
  { scenario: 'Ella dice: "Mis amigos dicen que estoy desperdiciando mi tiempo contigo."', category: 'frame', difficulty: 3, ideal_examples: ['Tus amigos no me han probado. Tú sí. Tú decides.','OK. Si decides que tienen razón, te ahorras escribirme luego.','Yo no estoy desperdiciando el mío. Si tú piensas que sí, lo hablamos sin pasarme los recados.'] },
  { scenario: 'Te dice: "Mi anterior pareja era millonario."', category: 'dominancia', difficulty: 3, ideal_examples: ['Y aquí estás conmigo. La plata no era suficiente, por algo será.','Bien por él. Yo no compito con cuentas bancarias.','Curioso que lo menciones. La gente feliz no habla del ex.'] },
  { scenario: 'Ella te dice: "Estás muy obsesionado conmigo."', category: 'frame', difficulty: 3, ideal_examples: ['No. Estoy interesado. Si pareciera obsesión, ya me habría ido.','Curioso. Yo solo respondo cuando me escribes tú primero.','Si "obsesión" es atención normal para ti, has tenido baja calidad antes.'] },
  { scenario: 'Te dice: "Me gusta cuando los hombres me ruegan."', category: 'frame', difficulty: 3, ideal_examples: ['Pues vas a tener que cambiar de gusto entonces. Yo no ruego.','OK. Suerte buscando ese tipo. Yo ya me voy.','Disfruta el patrón. A mí me gustan las mujeres que no necesitan ruegos.'] },
  { scenario: 'Ella dice: "Te tengo silenciado en el chat."', category: 'frame', difficulty: 3, ideal_examples: ['Bien. Yo tampoco vivo pendiente de notificaciones.','OK. Te leo cuando me escribes, no espero más.','Y aquí estás respondiéndome. Curioso silencio.'] },
  { scenario: 'Te dice: "Tu trabajo me da pena ajena."', category: 'dominancia', difficulty: 3, ideal_examples: ['Mi trabajo paga mis decisiones. Lo que tú pienses no las cambia.','OK. Y tú eres especialista en ¿qué exactamente?','Que te dé pena. A mí me da orgullo.'] },
  { scenario: 'Ella dice: "Yo soy de las que se va sin avisar."', category: 'frame', difficulty: 3, ideal_examples: ['OK. Yo no persigo. Si te vas, sigo con mi vida.','Bien. Estamos parejos: yo tampoco aviso si decido cortar.','Curioso valor el de avisar. Yo prefiero presencia, no anuncios.'] },
  { scenario: 'Te dice: "Tengo flashbacks con mi ex cuando estoy contigo."', category: 'frame', difficulty: 3, ideal_examples: ['Eso es tu trabajo emocional, no el mío. Resuélvelo o sal sola un tiempo.','OK. Si tu cabeza está con él, mejor llámalo.','No voy a competir con un fantasma. Cuando me veas a mí solo, hablamos.'] },

  // ── NIVEL 4 (20) ──
  { scenario: 'Tu pareja te llama en pleno trabajo gritando que su mamá está muriendo y exige que dejes todo YA.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma: "Dime exactamente qué pasó. Voy a coordinar."','Hablas con tu jefe en 1 minuto y te organizas. No abandonas sin avisar.','Vas, pero no porque grita. Vas porque la situación lo amerita.'] },
  { scenario: 'En medio de una venta importante, descubres que tu socio está sobornando al cliente y te pide que lo cubras.', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['"No te cubro. Esto se detiene ahora."','Documentas lo que viste por escrito en privado, para protegerte.','Le das 24h para devolverlo o lo reportas tú mismo a compliance.'] },
  { scenario: 'Una mujer te confiesa al oído en una fiesta que su pareja la maltrata, pero te pide silencio absoluto.', category: 'situacion_etica', difficulty: 4, ideal_examples: ['"Te creo. Vamos a un lugar más seguro y hablamos." No la dejas sola con él.','Le pasas contactos de líneas de ayuda en privado. No la presionas.','Respetas su tiempo pero le dejas claro que estás disponible.'] },
  { scenario: 'Te enteras de que tu pareja contrató a un detective para seguirte sin razón.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma: "Esto es desconfianza nivel grave. Esto se acabó."','Sin entrar en explicaciones. No tienes que probar nada.','Si hay patrón controlador, cortas comunicación y guardas evidencia.'] },
  { scenario: 'Tu mejor amiga (con la que nunca pasó nada) te besa de sorpresa cuando estás en relación seria.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Te apartas: "No. Eso no era." Hablas claro ahí mismo.','Le cuentas a tu pareja antes de que se entere por otro lado.','Pones distancia con la amiga hasta que el contexto se aclare.'] },
  { scenario: 'En un Uber, el conductor empieza a hablar de tus rutinas con detalles que no le diste.', category: 'situacion_intimidacion', difficulty: 4, ideal_examples: ['Calma fría: pides parar en un lugar público concurrido y te bajas.','Documentas placa + nombre + foto de perfil del conductor.','Reportas a la app inmediatamente. No subes a otro Uber esa noche.'] },
  { scenario: 'Tu hijo adolescente te confiesa que está siendo extorsionado por fotos íntimas que envió.', category: 'situacion_familia', difficulty: 4, ideal_examples: ['Calma: "Gracias por contarme. Esto lo resolvemos juntos, no estás solo."','NO pagas a los extorsionadores. Pagar abre puerta a más.','Denuncia formal a policía cibernética + bloqueo de cuentas.'] },
  { scenario: 'Tu jefe te pide que firmes un documento que sabes que es ilegal. Si te niegas, te despide.', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['No firmas. "Necesito revisarlo con asesoría legal antes de firmar."','Documentas la presión por escrito (correo a ti mismo desde mail personal).','Si te despide, consultas abogado laboral. La represalia por negarse a delito es ilegal.'] },
  { scenario: 'En un viaje familiar, descubres que tu hermano vendió la casa de tus padres sin avisarles.', category: 'situacion_familia', difficulty: 4, ideal_examples: ['Calma: hablas con tus padres primero, sin escándalo familiar inmediato.','Documentación legal: ¿tenía poder notarial? Si no, es fraude.','Decisión familiar + abogado. La sangre no exonera fraude patrimonial.'] },
  { scenario: 'Un compañero te pide que mientas en una entrevista interna que va a definir si lo despiden.', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['"No voy a mentir por ti. Si tienes argumentos, úsalos tú."','No es traición ser honesto. Es traición que te use como herramienta.','Si insiste, mantén distancia profesional. No mientes ni en chats ni en grabaciones.'] },
  { scenario: 'Tu pareja te confiesa que terminó una relación PREVIA con un suicidio del ex. Empiezas a notar señales similares con ella.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Hablas claro: "Lo que pasó con tu ex me importa. Necesito que estés en terapia, sin negociar."','Le ofreces acompañar a la primera sesión.','Si rechaza ayuda profesional, tomas distancia segura. No te conviertes en su único soporte.'] },
  { scenario: 'En un país extranjero te detienen en la calle por "documentos sospechosos" que están en orden.', category: 'situacion_intimidacion', difficulty: 4, ideal_examples: ['Calma absoluta: "Mis documentos están en orden. Quiero hablar con mi consulado AHORA."','No firmas nada en idioma que no domines. Pides traductor oficial.','Memorizas: nombres, placas, ubicación. Para reportar a consulado luego.'] },
  { scenario: 'Tu madre te exige que cortes contacto con tu pareja porque "no le gusta a Dios".', category: 'situacion_familia', difficulty: 4, ideal_examples: ['Calma firme: "Respeto tu fe. Mis decisiones de pareja las tomo yo."','Sin pelear: "Te amo, pero esta línea la cruzo yo solo."','Si te corta apoyo, lo asumes. La autonomía adulta tiene precio.'] },
  { scenario: 'Una colega que rechazaste sentimentalmente empieza a sabotearte en el trabajo de forma sutil.', category: 'situacion_trabajo', difficulty: 4, ideal_examples: ['Documentas cada incidente con timestamps y testigos.','Sin confrontación pública. Hablas con RRHH con evidencia armada.','Patrón de hostigamiento por rechazo afectivo es acoso laboral en muchas jurisdicciones.'] },
  { scenario: 'En medio de la noche, tu pareja te despierta amenazando con tirarse del balcón si te vas.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma: "No me voy a ir mientras estés así. Vamos a buscar ayuda profesional ahora." Llamas crisis line.','NO te quedas bajo chantaje emocional permanente. Pero esta noche, sí.','Mañana: terapia obligatoria o la relación se acaba. El chantaje suicida es violencia.'] },
  { scenario: 'Te enteras de que tu hermana mayor lleva años robando a tu mamá enferma.', category: 'situacion_familia', difficulty: 4, ideal_examples: ['Pruebas primero: bancos, recibos, cámaras si aplica.','Confrontación privada: "Devuelves o esto sale a la luz."','Si no devuelve: denuncia formal por estafa a adulto mayor. Es delito grave.'] },
  { scenario: 'Te invitan a un negocio que tiene cifras "muy buenas para ser verdad" y exigen aportar plata HOY.', category: 'situacion_etica', difficulty: 4, ideal_examples: ['Calma: "No invierto en algo que tengo que decidir hoy."','Pides documentos legales: registros, estados financieros auditados.','Si urgen, es señal de estafa. La urgencia es la herramienta del estafador.'] },
  { scenario: 'En un grupo de amigos de toda la vida, descubres que llevan años haciéndote bullying disimulado por sistema.', category: 'situacion_amigos', difficulty: 4, ideal_examples: ['Calma fría: "Acabo de notar X, Y, Z. Quiero entender qué pasa."','Si se ríen o niegan: te alejas sin escándalo. No discutes patrón.','Reconstruyes amistades nuevas. Lealtad con quien lo merece.'] },
  { scenario: 'Tu pareja te dice que si la dejas, va a contar mentiras sobre ti a tu familia y trabajo.', category: 'situacion_relacion', difficulty: 4, ideal_examples: ['Calma fría: "Adelante. Yo tengo mi versión y testigos."','La amenaza es chantaje. Documenta con captura.','Cortas la relación de todos modos. Vivir bajo chantaje es peor que el escándalo.'] },
  { scenario: 'Una persona desconocida te aborda en la calle y te dice que tu vida está en peligro por error de identidad.', category: 'situacion_intimidacion', difficulty: 4, ideal_examples: ['Calma: te mueves a lugar público con cámaras inmediatamente.','Le pides detalles concretos: nombres, fechas. Si no los tiene, podría ser estafa.','Si tiene detalles creíbles: vas a policía con esa info, no actúas solo.'] },

  // ── NIVEL 5 (20) ──
  { scenario: 'En una catástrofe, tienes el último puesto en el bote salvavidas y un padre con su bebé suplica que se lo des.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Cedes el bebé sin pensarlo. La vida del más vulnerable primero.','Si caben dos: insistes que el padre vaya con el bebé.','Aceptas las consecuencias. Tu humanidad vale más que sobrevivir a costa de un niño.'] },
  { scenario: 'Te enteras de que tu pareja embarazada está pensando en abortar SIN consultarte. Discrepan.', category: 'situacion_relacion', difficulty: 5, ideal_examples: ['Calma: "Esto debe doler para ti también. Hablémoslo sin presión."','Le dejas claro tu posición sin imponer. Es su cuerpo, decisión final es suya.','Si decide abortar, sostienes el dolor sin culpa eterna. Si decide tener, asumes paternidad completa.'] },
  { scenario: 'En una pandemia, tienes el último respirador del hospital y dos pacientes lo necesitan: tu padre y un niño desconocido.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Criterio médico decide, no familiar. Hablas con el médico.','Si quien tiene más años de vida potencial es el niño: aceptas con dolor.','Tu padre tendría dignidad de aceptar ese criterio. Honras eso.'] },
  { scenario: 'Un grupo armado entra a tu casa y te exige escoger a un familiar para que se lleven.', category: 'situacion_intimidacion', difficulty: 5, ideal_examples: ['Te ofreces tú. "Llévenme a mí." Sin titubear.','No seleccionas a nadie. La elección es la herramienta de poder de ellos.','Si te obligan en grupo: actúan unidos. "Nos llevan a todos o a ninguno."'] },
  { scenario: 'Descubres que tu hermano gemelo cometió un crimen serio y nadie sospecha. Te están investigando a TI por error.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Te niegas a confesar algo que no hiciste. La verdad debe salir.','Hablas privado con tu hermano: "Te entregas o lo hago yo. No iré a la cárcel por ti."','Buscas abogado inmediato para limpiar tu nombre con evidencia.'] },
  { scenario: 'Tu hijo de 17 te dice que va a alistarse en una guerra que sabes que es injusta.', category: 'situacion_familia', difficulty: 5, ideal_examples: ['Calma: "Hablemos del por qué. Quiero entender tu razón completa."','Compartes tu visión sin imponer. Es su decisión final.','Le ofreces alternativas legítimas para servir sin armas: voluntariado, médico, etc.'] },
  { scenario: 'En un viaje de negocios, te ofrecen un trato que va a destruir económicamente a una comunidad indígena entera. Pagan millones.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Te niegas. "No participo en eso."','Documentas el ofrecimiento. Si es ilegal, lo reportas.','Algunos millones no compran un alma. El dinero llega de otra forma.'] },
  { scenario: 'Tu pareja descubre que has tenido un hijo secreto de antes de conocerla. Te pide elegir entre la familia nueva o el hijo.', category: 'situacion_relacion', difficulty: 5, ideal_examples: ['Calma absoluta: "Mi hijo no es negociable. Si esa es tu condición, esto se acabó."','No abandonas a un hijo por una pareja. Nunca.','Si ella ama de verdad, va a integrar la realidad. Si no puede, no era el amor que prometía.'] },
  { scenario: 'En un atentado terrorista, eres médico y tienes que decidir entre operar al herido grave o al terrorista herido (también grave).', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Triage médico: el que tenga más probabilidades de sobrevivir primero.','El juramento médico no distingue víctima de victimario.','Aceptas que te juzguen después. Hiciste lo correcto por tu profesión.'] },
  { scenario: 'Te enteras de que tu pareja te ha sido infiel con tu mejor amigo. Ambos te ruegan perdón juntos.', category: 'situacion_relacion', difficulty: 5, ideal_examples: ['Calma fría: "Los dos quedan eliminados de mi vida. Punto."','No negocias con dos traiciones simultáneas. Es claridad, no rencor.','Tiempo para procesar. Quizás algún día perdones, pero relaciones no se recuperan.'] },
  { scenario: 'En medio del Atlántico, tu velero se hunde. Solo cabe una persona en el chaleco y son tú y tu mejor amigo.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['Compartes el chaleco por turnos mientras esperan rescate. 30 min cada uno.','Si uno tiene menos resistencia: él va primero. Sin discutirlo en pánico.','Aceptas que ambos pueden no sobrevivir. Hiciste lo posible juntos.'] },
  { scenario: 'Un familiar tuyo necesita un trasplante de riñón. Tú eres compatible pero significaría dejar a tus hijos sin padre si algo sale mal.', category: 'situacion_familia', difficulty: 5, ideal_examples: ['Decisión informada: estadísticas reales, riesgo médico exacto.','Conversación con tus hijos primero. Ellos opinan sobre el riesgo.','Si decides donar: testamento + plan financiero por si pasa lo peor. Si no donas: paz con esa decisión.'] },
  { scenario: 'En tortura/interrogatorio, te exigen confesar un crimen que no cometiste a cambio de salvar a tu familia.', category: 'situacion_intimidacion', difficulty: 5, ideal_examples: ['Confiesa lo que sea para preservar vidas. Una confesión bajo tortura es invalidable después.','Memoriza detalles del lugar/personas para denuncia posterior.','Tu vida la rescatas después con apoyo de organizaciones de DDHH.'] },
  { scenario: 'Te diagnostican enfermedad terminal. Tu pareja no lo sabe. Tú decides terminar la relación para no hacerla sufrir.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['No decides solo. Le das a ella la opción de elegir, con la verdad completa.','Decidir por otro adulto es paternalista. Ella tiene derecho a su elección.','Si termina, termina. Si se queda, valora ese amor real.'] },
  { scenario: 'Eres bombero. Quedas atrapado en un piso alto con 3 niños desconocidos. El rescate llegará en 10 min pero el fuego en 5.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['Sales con los niños por la ruta más viable, aunque sea peligrosa.','No te quedas a esperar. Mejor intentar y caer luchando que esperar y morir todos.','Comunica posición por radio hasta el último segundo. El protocolo salva vidas.'] },
  { scenario: 'Tu hijo de 25 años te confiesa que mató a alguien en defensa propia hace 5 años y nunca lo reportó.', category: 'situacion_familia', difficulty: 5, ideal_examples: ['Calma: "Te creo. Vamos a buscar abogado AHORA."','Defensa propia documentada se defiende mejor con asesoría legal real.','Cargar eso 5 años destruye por dentro. Procesarlo legal y emocionalmente.'] },
  { scenario: 'En una sociedad post-apocalíptica, tu grupo te pide eliminar a un miembro contagioso para salvar a los demás.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Buscas alternativas primero: aislamiento, cuarentena, salida del grupo con suministros.','La eliminación es último recurso, no primer instinto.','Si llega a serlo: no te toca a ti decidir solo. Decisión colectiva documentada.'] },
  { scenario: 'Tu pareja muere. Su última voluntad fue que NUNCA cuides a su hijo de relación anterior (que te adora). Su familia lo abandona.', category: 'situacion_emocional', difficulty: 5, ideal_examples: ['La última voluntad emocional no obliga legal ni moralmente cuando hay un niño en riesgo.','Hablas con servicios sociales y abogado. La protección al menor está sobre el deseo de adulto.','Si lo puedes acoger con calidad: hazlo. Si no, asegúrate de que llegue a manos buenas.'] },
  { scenario: 'En un naufragio, sobrevives con dos extraños. Se acaba la comida. Tras semanas, te proponen el último recurso.', category: 'situacion_etica', difficulty: 5, ideal_examples: ['Te niegas hasta el último momento. Existe historia (caso Mignonette) y consecuencias legales.','Buscas alternativas extremas antes: pescar, signos de barcos, racionar urinario.','Si llega: la línea es solo de quien ya murió natural, jamás matar para comer.'] },
  { scenario: 'Te enteras de que tu mejor amigo planeó por años el "accidente" que mató a tu pareja, por amor obsesivo hacia ti.', category: 'situacion_amigos', difficulty: 5, ideal_examples: ['No reaccionas en el momento. Sales de su presencia con cualquier excusa.','Documentas todo lo que recuerdes: mensajes, fechas, conversaciones.','Abogado + denuncia formal. No buscas venganza personal — la justicia se ejecuta institucionalmente.'] },
]

module.exports = { SHIT_TEST_SCENARIOS }
