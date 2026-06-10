// ============================================================
// SHIT TESTS — escenarios sociales clásicos para el juego /shitest
// ============================================================
// Categorías: dominancia, humor, frame, confianza, celos, validacion, comfort
// difficulty: 1 (fácil) → 3 (avanzado)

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
]

module.exports = { SHIT_TEST_SCENARIOS }
