#!/usr/bin/env node
/**
 * build-knowledge.js
 * Procesa los PDFs extraídos y genera src/data/libros-knowledge.js
 * con shit tests estructurados + resúmenes temáticos de cada libro.
 *
 * Ejecutar: node build-knowledge.js
 */

const fs = require('fs')
const path = require('path')

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '_extracted_pdfs.json')))

// ═══════════════════════════════════════════════
// 1. Parse 110 shit tests (con 4 opciones)
// ═══════════════════════════════════════════════
function parse110() {
  const text = raw.shittests_110
  const tests = []
  // Split by numbered test headers
  const parts = text.split(/(?=\d+\.\s*SHIT TEST:)/)
  for (const part of parts) {
    const hm = part.match(/^(\d+)\.\s*SHIT TEST:\s*(.+?)(?:\s+A\))/s)
    if (!hm) continue
    const num = parseInt(hm[1])
    const test = hm[2].trim()
    const am = part.match(/A\)\s*(.+?)\s*B\)/s)
    const bm = part.match(/B\)\s*(.+?)\s*C\)/s)
    const cm = part.match(/C\)\s*(.+?)\s*D\)/s)
    const dm = part.match(/D\)\s*(.+?)$/s)
    if (!am || !bm || !cm || !dm) continue
    tests.push({
      test: test.replace(/\s+/g, ' '),
      options: [
        am[1].trim().replace(/\s+/g, ' '),
        bm[1].trim().replace(/\s+/g, ' '),
        cm[1].trim().replace(/\s+/g, ' '),
        dm[1].trim().replace(/\s+/g, ' '),
      ],
      source: '110ST'
    })
  }
  console.log(`  110 Shit Tests parsed: ${tests.length}`)
  return tests
}

// ═══════════════════════════════════════════════
// 2. Parse 100 Shit Tests Velacu (test + respuestas)
// ═══════════════════════════════════════════════
function parseVelacu100() {
  // This data is from the inline PDF the user sent
  const tests = [
    { test: '¿Crees que soy linda?', responses: ['No hay mujer fea, solo falta de alcohol.', 'Pregúntame con dos viagras encima.', '¿Cuándo te peinas, te bañas?'] },
    { test: '¿Eres gay?', responses: ['Como tu ex.', 'Qué rara forma de coquetear.', 'Si te parezco guapo, solo dilo.'] },
    { test: '¿Cuántos años tienes?', responses: ['Llegando a los 70.', 'Podría ser tu padre, pervertida.', 'Podría ser tu hijo, pervertida.'] },
    { test: '¿Qué onda con tu cabello?', responses: ['¿Qué onda con tus modales?'] },
    { test: '¿Cuántos mides?', responses: ['¿De largo o de grueso?', 'Creo que el doble que tú.', 'Parado o dormido?'] },
    { test: '¿De qué trabajas?', responses: ['Criptoescritor, solo acepto Bitcoin.', 'Bailo en los semáforos.', 'Campesino nuclear, info clasificada.'] },
    { test: '¿Cuál es tu color favorito?', responses: ['El de mis ojos.', 'El de tus nalgas.', 'El verde de los billetes.'] },
    { test: '¿Me amas?', responses: ['¿A poco crees en el amor?', 'Jesús te ama más que yo.', 'Mientras me siga pagando tu mamá, todo bien.'] },
    { test: '¿Te conozco?', responses: ['No te pareces a la foto de Tinder.', 'No estabas manifestando un malandro.', 'La verdad, quería hablar con tu amiga.'] },
    { test: '¿Le dices eso a todas?', responses: ['Solo a las que van al gym.', 'Solo a las bandidas.', 'Solo a las niñas de casa.'] },
    { test: '¿Tienes Instagram? Da tu Instagram.', responses: ['¿El de las bandidas o el de las niñas de casa?', 'Ya tengo muchos fans, gracias.', 'Solo tengo OnlyFans.', 'Solo se los doy a las famosas.'] },
    { test: 'Sígueme en Insta.', responses: ['Solo sigo a las famosas.'] },
    { test: 'Tengo novio.', responses: ['Te felicito, como te decía.', 'Y yo un perro.', 'Recién nos conocemos y ya me cuentas tus problemas.', 'Y yo esposa y no digo nada.'] },
    { test: '¿Me compras un trago?', responses: ['Si sobria ya te gusté, imagínate con un trago.'] },
    { test: '¿Por qué no me tomas en serio?', responses: ['Por respeto a mi matrimonio.', 'Para que no te enamores.', 'Tus papás solo me pagaron para hacerte reír.'] },
    { test: '¿Ese es tu mejor frase?', responses: ['¿Ese es tu mejor pregunta?', 'La mejor la guardo para las famosas niñas de casa bandidas.', '¿Ese es tu mejor peinado?'] },
    { test: 'Qué lindo, qué dulce.', responses: ['Es que comí piña.', 'A alguien no le dieron atención en su casa.'] },
    { test: '¿Si se equivoca o se confunde?', responses: ['Ey, repasemos, esta es la izquierda, esta es la derecha.', 'Nunca conocí a alguien que no sepa contar del 1 al 10.'] },
    { test: '¿Me extrañaste?', responses: ['No tanto como tú a mí.'] },
    { test: 'Eres un imbécil.', responses: ['El peor de todos.', 'Como te encanta.'] },
    { test: '¿Por qué eres así?', responses: ['¿Sexy?', '¿Guapo?', '¿Famoso?'] },
    { test: '¿Me caes mal?', responses: ['Como te encanta.', '¿Qué puedo hacer para caerme peor?'] },
    { test: '¿Tienes novia?', responses: ['Mi esposa no me deja.', 'Mi esposa y hijos cuentan.'] },
    { test: '¿Tienes hijos?', responses: ['¿Quieres ser la madrastra, no?', 'Hasta ahora no me han denunciado.', 'Tengo pensiones en regla.'] },
    { test: 'Soy ninfómana.', responses: ['¿Y cuántos meses de vida tiene?', 'Esa enfermedad es mortal, ¿no?'] },
    { test: '¿Me ayudas a arreglar X?', responses: ['Dale, nos vemos en el motel a las 6 p.m.'] },
    { test: '¿Estás tratando de emborracharme?', responses: ['No, tú a mí.'] },
    { test: '¿Se nota que tienes varias mujeres?', responses: ['Trabajando para OnlyFans.'] },
    { test: '¿Cuáles son tus intenciones conmigo?', responses: ['Además de llevarte al altar.', 'Además de hacerte 10 hijos.', 'Además de amarrarte a la cama.'] },
    { test: '¿Quieres algo serio?', responses: ['¿Quién es Sergio?', 'Me gusta más lo chistoso.', 'No soy Sergio.'] },
    { test: 'Ya que eres mujeriego.', responses: ['¿Stalker, no?'] },
    { test: '¿Esto funciona con todas?', responses: ['No funciona con bandidas.', 'Solo con las bonitas.'] },
    { test: '¿Piensas casarte?', responses: ['Ponle fecha.', 'Ya que insistes.'] },
    { test: 'Lo que pasa es que no estoy arreglada hoy.', responses: ['Si no te bañaste, solo dilo.'] },
    { test: '¿A dónde vamos?', responses: ['No parece un motel.'] },
    { test: '¿Se nota que eres mujeriego?', responses: ['Tienes ojo para el talento.', 'Tres novias no es mujeriego.'] },
    { test: 'No salgo con bajitos.', responses: ['Qué bueno, porque no te iba a sacar del cuarto.'] },
    { test: '¿Crees en el amor a primera vista?', responses: ['Solo a 3 cogidas.'] },
    { test: '¿Con cuántas has estado?', responses: ['Solo la puntita o completo.', 'Hoy no muchas.'] },
    { test: '¿Me sostienes la cartera?', responses: ['Abres la cartera y finges que le robas.'] },
    { test: '¿Te extraño?', responses: ['Extrañaría que no sea así.', 'Lo sé.'] },
    { test: '¿Perros o gatos?', responses: ['Tortugas, especialmente ninja.'] },
    { test: '¿Vamos por un cargador?', responses: ['Pero no me violes.'] },
    { test: '¿No va a pasar nada?', responses: ['No te me aceleres.'] },
    { test: '¿Pareces secuestrador?', responses: ['Solo de famosas.'] },
    { test: '¿Eres muy callado?', responses: ['Si quieres mi atención, solo dilo.'] },
    { test: '¿Me dijiste tonta?', responses: ['Te acepto tal y como eres.'] },
    { test: '¿Sabes que este chico X?', responses: ['Esta cita se acabó.'] },
    { test: '¿Eres guapo y lindo?', responses: ['Dime algo que no sepa.'] },
    { test: '¿Dame tu celular para revisarlo?', responses: ['Ya tengo la última versión, gracias.', 'Ya lo revisa el técnico, gracias.'] },
    { test: '¿Te gustan las chaparritas?', responses: ['5 cm más y hubieras sido perfecta.'] },
    { test: '¿Me gusta que me compren cosas?', responses: ['Conozco un sugar para ti.'] },
    { test: '¿Tengo muchos pretendientes?', responses: ['¿Por qué no te casaste con ninguno?'] },
    { test: '¿Una niña guapa como yo?', responses: ['¿Dónde? ¿Dónde?'] },
    { test: '¿Qué opinas de la política?', responses: ['Votaré por Messi cuando esté disponible.'] },
    { test: '¿Solo quieres acostarte conmigo, no?', responses: ['Parado también.'] },
    { test: '¿Mantiene un tema serio, es lógica?', responses: ['No tienes muchos amigos, ¿verdad?', 'Si quieres aprender algo, hubiera ido a la U.'] },
    { test: '¿Qué estudias?', responses: ['La vida de las mujeres sin papá.'] },
    { test: '¿Das vibras de escorpio?', responses: ['De los peores.', 'Si te parezco lindo, solo dilo.'] },
    { test: '¿Eres virgen?', responses: ['No soy virgo, soy tauro.', '¿Qué quieres?'] },
    { test: '¿Estás soltero?', responses: ['Mi esposa cuenta?', 'Complicado.'] },
    { test: '¿De seguro la tienes chiquita?', responses: ['Naa, 2 cm es bastante.', 'Parada es más chiquita.'] },
    { test: '¿Eres muy joven?', responses: ['Son mis genes asiáticos.', 'En realidad, llego a los 60.'] },
    { test: '¿Yo sí me quiero casar?', responses: ['Solo para fieles como yo.', 'Me apunto ya que insistes.'] },
    { test: '¿No eres mi tipo?', responses: ['¿Me vas a donar sangre?'] },
    { test: '¿Qué somos?', responses: ['Sobrevivientes del COVID.', 'No nos casamos ya.'] },
    { test: '¿Me puedes esperar aquí?', responses: ['Solo si ladras.', 'Solo si obedeces primero.', 'Si me traes un café.'] },
    { test: '¿Se supone que los hombres paguen?', responses: ['Se supone que las mujeres cocinen.'] },
    { test: '¿Solo hablo con guapos?', responses: ['Gracias.'] },
    { test: '¿Deberías rasurarte?', responses: ['Lo mismo digo.'] },
    { test: '¿Qué hace creer que tengo algo contigo?', responses: ['Mi horóscopo.'] },
    { test: '¿Ya superaste a tu ex?', responses: ['Te estás proyectando en mí.'] },
    { test: '¿Me voy a enojar si te amenazo?', responses: ['Uff, ese es mi fetiche.'] },
    { test: '¿Pareces asesino?', responses: ['Ven a mi sótano y averígualo.', 'Solo de famosas.'] },
    { test: '¿Por qué no tomas?', responses: ['Solo me drogo, gracias.'] },
    { test: '¿Te presento a mi amigo?', responses: ['Me llamas para la boda.'] },
    { test: '¿Si dice algo interesante?', responses: ['¿Segura que eres mujer?', 'Wow, voy a empezar a ponerte atención.'] },
    { test: '¿Eres abogado?', responses: ['¿A quién violaste?'] },
    { test: '¿Eres médico?', responses: ['Ahora no tengo la cura para las bandidas.'] },
    { test: '¿Qué buscas en una relación?', responses: ['Una buena madrastra para mis hijos.'] },
    { test: '¿Te gustan las inteligentes?', responses: ['Las de inteligencia artificial.', 'No me hables si no tienes una maestría.'] },
    { test: '¿Si me traicionarias, cómo lo harías?', responses: ['¿Cómo era que lo hice?'] },
    { test: '¿Por qué tardas en contestar?', responses: ['En el penal tenemos horarios.'] },
    { test: '¿Te gustan mis uñas?', responses: ['Es mi espalda, claro.'] },
    { test: '¿Feo?', responses: ['El que más te gusta.'] },
    { test: '¿Te gustan las mujeres fáciles o las difíciles?', responses: ['Me gustan las mujeres que saben lo que quieren.'] },
    { test: '¿Sueñas conmigo?', responses: ['Si quieres un espacio en mi cama, solo dímelo.'] },
    { test: '¿Cuántas mujeres has besado?', responses: ['Solo las que sabían besar tan bien como tú.'] },
    { test: '¿Cambiarías algo de mí?', responses: ['Que no hagas preguntas pendejas.', 'Que no jodas.'] },
    { test: '¿Te gustan las rubias o castañas?', responses: ['La que me acepte con mis 7 hijos.'] },
    { test: '¿Cuánto mides?', responses: ['Parado o dormido?'] },
    { test: '¿Qué tienes para ofrecerme?', responses: ['3 cm.', '30 cm.'] },
    { test: '¿Dónde vives?', responses: ['En el corazón de una bandida.'] },
    { test: '¿Me dices tu nombre?', responses: ['El amor de tu vida.'] },
    { test: '¿Qué se siente tener una nena linda?', responses: ['Requisito básico, ¿qué más das?'] },
    { test: '¿Te molesta si beso a otra mujer?', responses: ['Qué rara forma de proponerme un trío.'] },
    { test: '¿Yo o ella?', responses: ['¿Cuál me conviene más?', 'Qué rara forma de proponerme un trío.'] },
    { test: '¿Cuál es la chica más guapa para ti?', responses: ['Falta poco para conocer a todas.'] },
    { test: '¿A mí me gustan morenos/blancos?', responses: ['Morenos, toco claro (si eres blanco).', 'Blancos, tono moreno (si eres moreno).'] },
  ]
  console.log(`  100 Shit Tests Velacu parsed: ${tests.length}`)
  return tests.map(t => ({ ...t, source: '100V' }))
}

// ═══════════════════════════════════════════════
// 3. Extract key knowledge blocks from each book
// ═══════════════════════════════════════════════
function extractKnowledge() {
  const knowledge = {}

  // --- LIBRO SIGMA ---
  const sigma = raw.libro_sigma
  knowledge.sigma = {
    title: 'SIGMA - Mateo Muñoz',
    topics: {}
  }
  const sigmaTopics = [
    'SIGMA', 'EVOLUCIÓN', 'LOS ÓVULOS SON CAROS', 'QUÉ ES SER UN HOMBRE',
    'MARCO MENTAL', 'PROPÓSITO', 'CONFIANZA', 'HIPERGAMIA', 'RECHAZO',
    'MERCADO SEXUAL', 'AMOR', 'SIMP', 'AMOR ROMÁNTICO', 'NENAS', 'AMOR FRÍO',
    'SANGRE FRÍA', 'LENGUAJE CORPORAL', 'CARISMA', 'GAME/JUEGO/RIZZ',
    'EL LADO OSCURO', 'DISCIPLINA', 'ARTES MARCIALES', 'ESTATUS',
    'DINERO', 'NEGOCIAR', 'ESTRATEGIA', 'TESTOSTERONA', 'DOPAMINA',
    'AUTOESTIMA', 'EGO', 'ANTIFRAGIL', 'LOS VIKINGOS', 'FELICIDAD',
    'DEPRESIÓN', 'PORNOGRAFÍA', 'ALCOHOL', 'RELACIONES', 'MATRIMONIO',
  ]
  for (const topic of sigmaTopics) {
    const rx = new RegExp(topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+', 'i')
    const idx = sigma.search(rx)
    if (idx > -1) {
      const chunk = sigma.slice(idx, idx + 2000).replace(/\s+/g, ' ').trim()
      knowledge.sigma.topics[topic.toLowerCase().replace(/[^a-záéíóúñ]/g, '_')] = chunk.slice(0, 1500)
    }
  }

  // --- 120 LECCIONES ---
  const lecciones = raw.lecciones_120
  knowledge.lecciones = {
    title: '120 Lecciones - Mateo Muñoz (Barca)',
    topics: {}
  }
  const leccionTopics = [
    'TU ESFERA DE INFLUENCIA', 'ALFA O BETA', 'CAMBIA TU PUTA VIDA',
    'JUEGO', 'GUERRA PSICOLÓGICA', 'LENGUAJE CORPORAL', 'VALIDACIÓN',
    'AMISTADES PELIGROSAS', 'MATRIMONIO', 'VIDA SECRETA', 'ERES FEO',
    'SUPREMA CONFIANZA', 'NENAS', 'CONFIANZA', 'ESTATUS', 'TIRANÍA FEMENINA',
    'ERES COMO UN REY', 'NO LES DEBES NADA', 'SANGRE FRÍA', 'FE CIEGA',
    'OBSESIÓN', 'CORRUPCIÓN FEMENINA', 'EL MITO DEL ALMA GEMELA',
    'SUPERA A TU EX', 'FRIENDZONE', 'CELOS', 'SIMPING', 'HOMBRÍA',
  ]
  for (const topic of leccionTopics) {
    const rx = new RegExp(topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+', 'i')
    const idx = lecciones.search(rx)
    if (idx > -1) {
      const chunk = lecciones.slice(idx, idx + 2000).replace(/\s+/g, ' ').trim()
      knowledge.lecciones.topics[topic.toLowerCase().replace(/[^a-záéíóúñ]/g, '_')] = chunk.slice(0, 1500)
    }
  }

  // --- BIBLIA DE LA SEDUCCIÓN ---
  const biblia = raw.biblia_seduccion
  knowledge.seduccion = {
    title: 'La Biblia de la Seducción - Academia Para Caballeros',
    topics: {}
  }
  const seduccionTopics = [
    'LA ATRACCIÓN', 'EL MACHO ALFA', 'El Beta', 'Actitud de poder',
    'Lenguaje corporal de un alfa', 'LAS MUJERES', 'FBDP', 'Preselección',
    'Defensas femeninas', 'LA CONQUISTA', 'Rompiendo el hielo',
    'Hacia lo sexual', 'El beso', 'FRIENDZONEADOS', 'El miedo al rechazo',
    'Romance', 'DIGITALIZACIÓN', 'RE-CONQUISTANDO',
  ]
  for (const topic of seduccionTopics) {
    const rx = new RegExp(topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+', 'i')
    const idx = biblia.search(rx)
    if (idx > -1) {
      // Clean double chars from bad PDF extraction
      let chunk = biblia.slice(idx, idx + 3000).replace(/\s+/g, ' ').trim()
      // Remove double-letter artifact from PDF (e.g. "AA CC AA" -> "ACA")
      chunk = chunk.replace(/([A-ZÁÉÍÓÚÑa-záéíóúñ])\s+\1/g, '$1')
      knowledge.seduccion.topics[topic.toLowerCase().replace(/[^a-záéíóúñ]/g, '_')] = chunk.slice(0, 1500)
    }
  }

  // --- MANIPULACIÓN Y PSICOLOGÍA OSCURA ---
  const manip = raw.manipulacion_oscura
  knowledge.manipulacion = {
    title: 'Manipulación y Psicología Oscura - Alejandro Mendoza',
    topics: {}
  }
  const manipTopics = [
    'PERSUASIÓN', 'MANIPULACIÓN', 'PNL', 'LENGUAJE CORPORAL',
    'ENGAÑO', 'LAVADO DE CEREBRO', 'HIPNOSIS', 'CONTROL MENTAL',
    'NARCISIST', 'EMOCIONAL', 'PSICÓPAT', 'GASLIGHTING',
  ]
  for (const topic of manipTopics) {
    const rx = new RegExp(topic, 'i')
    const idx = manip.search(rx)
    if (idx > -1) {
      const start = Math.max(0, idx - 100)
      const chunk = manip.slice(start, start + 2000).replace(/\s+/g, ' ').trim()
      knowledge.manipulacion.topics[topic.toLowerCase().replace(/[^a-záéíóúñ]/g, '_')] = chunk.slice(0, 1500)
    }
  }

  // --- PSICOLOGÍA SOCIAL ---
  const psico = raw.psicologia_social
  knowledge.psicologia_social = {
    title: 'Psicología Social',
    topics: {}
  }
  const psicoTopics = [
    'INFLUENCIA SOCIAL', 'PERSUASIÓN', 'CONFORMIDAD', 'OBEDIENCIA',
    'ATRACCIÓN INTERPERSONAL', 'ESTEREOTIPOS', 'PREJUICIO',
    'IDENTIDAD SOCIAL', 'COGNICIÓN SOCIAL', 'ACTITUDES',
    'DISONANCIA COGNITIVA', 'AGRESIÓN', 'CONDUCTA PROSOCIAL',
    'LIDERAZGO', 'PODER SOCIAL',
  ]
  for (const topic of psicoTopics) {
    const rx = new RegExp(topic, 'i')
    const idx = psico.search(rx)
    if (idx > -1) {
      const start = Math.max(0, idx - 100)
      const chunk = psico.slice(start, start + 2000).replace(/\s+/g, ' ').trim()
      knowledge.psicologia_social.topics[topic.toLowerCase().replace(/[^a-záéíóúñ]/g, '_')] = chunk.slice(0, 1500)
    }
  }

  return knowledge
}

// ═══════════════════════════════════════════════
// 4. Build master system prompt for social situations
// ═══════════════════════════════════════════════
function buildSocialSystemPrompt(knowledge) {
  // Condense each book into a ~500 word summary of key principles
  const summaries = []

  summaries.push(`📖 SIGMA (Mateo Muñoz):
- El hombre es descartable por naturaleza → debe volverse indispensable
- Marco mental pragmático: sin fantasías, sin deseos irreales, ver la realidad cruda
- Planifica de principio a fin, nada a la suerte (diferencia clave con alfas)
- Ponerte a ti primero, solo luego velar por quienes te son leales
- Ser implacable con objetivos: dinero, estatus, mujeres o vida tranquila
- Disciplina > motivación. Cuidar cuerpo, mente y espíritu como herramientas de lucha
- Sangre fría: nunca reaccionar emocionalmente ante provocaciones
- Antifragilidad: lo que no te mata te fortalece, busca incomodidad
- Mentalidad vikinga: tomar lo que quieres sin pedir permiso ni perdón
- El rechazo es un filtro, no un fracaso
- Nunca mostrar desesperación — la desesperación es repulsiva
- Los espermatozoides son baratos, los óvulos caros → entiende hipergamia
- Mercado sexual: tu valor depende de estatus, físico, carisma y recursos
- Pornografía y alcohol son venenos que destruyen tu disciplina y testosterona
- SIMP = hombre que sacrifica su dignidad por atención femenina → nunca
- Marco mental fuerte = no justificarte, no pedir validación, no reaccionar`)

  summaries.push(`📖 120 LECCIONES (Mateo Muñoz - Barca):
- Tu esfera de influencia: no puedes salvar al mundo, enfócate en ti
- Alfa vs Beta: activos (construyen valor) vs pasivos (consumen valor)
- Juego interno y externo: primero arregla tu mentalidad, luego tus habilidades sociales
- Guerra psicológica: todo en las relaciones es negociación de poder
- Lenguaje corporal: ocupa espacio, mantén contacto visual, no cruces brazos
- Validación: las mujeres buscan validación masculina, no se la des gratis
- Las mujeres NO son tus amigas si quieres algo romántico — evita la friendzone
- Vida secreta de las mujeres: tienen una vida social/sexual que no te muestran
- ¿Eres feo? No importa — estatus, actitud y frame compensan todo
- Suprema confianza: actúa como si ya tuvieras lo que quieres
- Tiranía femenina: no le des autoridad sobre tus decisiones
- Ella es una niña, tú el rey: lidera siempre, no pidas permiso
- Obsesión: para olvidarla, reemplázala con propósito y otras opciones
- Mito del alma gemela: no existe, es marketing emocional
- Supera a tu ex: contacto cero, mejora física, nuevas opciones`)

  summaries.push(`📖 LA BIBLIA DE LA SEDUCCIÓN (Academia Para Caballeros):
- Atracción: no se negocia, se genera con actitud, presencia y valor
- Identidad poderosa: sé congruente con lo que proyectas
- Macho Alfa: no es el agresivo, es el que tiene control de sí mismo
- Evitar: el pantallero, el dizque, el pasivo-agresivo, el celoso, el que dice SÍ a todo
- Actitud de poder: tener dominio sobre tu entorno y emociones
- Lenguaje corporal alfa: relájate, extiende tu cuerpo, contacto visual firme
- Las mujeres: FBDP (Fuck Buddy/Date/Provider) — saben categorizarte rápido
- Preselección: si otras te quieren, ella te querrá más
- Status + identidad poderosa + presencia = atracción inevitable
- Defensas femeninas: shit tests, amigas cockblock, "tengo novio"
- La conquista: romper hielo → escalar físico → tensión sexual → cierre
- Push-pull: cumplido + broma, interés + desinterés, caliente + frío
- Friendzone: entras por miedo, sales con desapego y nuevas opciones
- Rechazo: tus inseguridades son tu peor enemigo, no el rechazo en sí
- Digital: tu perfil es tu carta de presentación, calidad > cantidad`)

  summaries.push(`📖 MANIPULACIÓN Y PSICOLOGÍA OSCURA (Alejandro Mendoza):
- Persuasión: reciprocidad, escasez, autoridad, compromiso, prueba social, simpatía
- PNL: anclaje emocional, rapport, modelado de comportamiento
- Lenguaje corporal: microexpresiones delatan verdad vs mentira
- Control de marco (frame control): quien controla el marco controla la interacción
- Detectar manipuladores: inconsistencia entre palabras y acciones
- Gaslighting: hacer dudar a alguien de su propia realidad — reconócelo y sal
- Narcisistas: love bombing → devaluación → descarte — patrón predecible
- Inteligencia emocional oscura: usar emociones ajenas estratégicamente
- Técnicas de negociación: anclar primero, crear urgencia, dar opciones controladas
- Proyectar autoridad: postura, voz grave, pausas, contacto visual dominante`)

  summaries.push(`📖 PSICOLOGÍA SOCIAL:
- Influencia social: conformidad (Asch), obediencia (Milgram), compliance
- Atracción interpersonal: proximidad, similaridad, reciprocidad, atractivo físico
- Disonancia cognitiva: cuando tus acciones contradicen tus creencias, cambias una
- Efecto halo: si eres atractivo/exitoso, la gente asume que eres bueno en todo
- Prueba social: la gente hace lo que otros hacen, especialmente en incertidumbre
- Escasez: lo que es escaso o difícil de conseguir se percibe como más valioso
- Identidad social: perteneces a grupos y esto afecta cómo te ves y te ven
- Liderazgo: no es el más fuerte, es el más adaptable y el que más valor aporta`)

  summaries.push(`📖 SHIT TESTS — TÉCNICAS CLAVE:
- AMPLIFICA Y EXAGERA: lleva el test al extremo absurdo
- REDUCCIÓN AL ABSURDO: responde con humor ridículo
- CAMBIAR DIRECCIÓN: desvía el tema, mantén el control
- RIDICULIZACIÓN: humor obvio que demuestre que no te afecta
- NUNCA reacciones emocionalmente — mantén marco fuerte
- NUNCA te justifiques — justificarte = ponerte debajo de ella
- NUNCA respondas con lógica — responde con emoción/creatividad
- Categorías: dominancia, obediencia, capacidad, verbales, comportamentales
- Niveles: básicos → avanzados → nucleares. Si fallas los básicos, escalan
- Pasar = sube tu valor. Fallar = baja tu valor y escalan los tests
- Los shit tests son inconscientes en su mayoría — son OPORTUNIDADES`)

  return summaries.join('\n\n')
}

// ═══════════════════════════════════════════════
// 5. Generate output file
// ═══════════════════════════════════════════════
const tests110 = parse110()
const tests100 = parseVelacu100()
const knowledge = extractKnowledge()
const socialPrompt = buildSocialSystemPrompt(knowledge)

// Combine all shit tests into one flat array for /shitest
const allShitTests = [
  ...tests100.map(t => ({
    test: t.test,
    responses: t.responses,
    source: t.source,
  })),
  ...tests110.map(t => ({
    test: t.test,
    responses: t.options, // all 4 options as possible responses
    source: t.source,
  })),
]

// Build topic index for context-aware lookup
const topicIndex = {}
for (const [bookKey, book] of Object.entries(knowledge)) {
  for (const [topicKey, text] of Object.entries(book.topics || {})) {
    const key = topicKey.replace(/_/g, ' ')
    topicIndex[key] = { book: book.title || bookKey, text }
  }
}

const output = `// ═══════════════════════════════════════════════════════════
// LIBROS KNOWLEDGE BASE — Auto-generado por build-knowledge.js
// Fuentes: Sigma, 120 Lecciones, Biblia de la Seducción,
//          Psicología Oscura, Psicología Social, 100+110 Shit Tests
// ═══════════════════════════════════════════════════════════

const SHIT_TESTS_PDF = ${JSON.stringify(allShitTests, null, 2)};

const SOCIAL_SYSTEM_PROMPT = ${JSON.stringify(socialPrompt)};

const TOPIC_INDEX = ${JSON.stringify(topicIndex, null, 2)};

/**
 * Busca los bloques de conocimiento más relevantes para un texto dado.
 * Retorna un string con los chunks más relevantes (max ~2000 chars).
 */
function findRelevantKnowledge(text, maxChars = 2000) {
  if (!text) return ''
  const t = text.toLowerCase()
  const keywords = {
    // Shit tests / respuestas
    'shit_test': ['shit test', 'shittest', 'prueba social', 'test social', 'que le digo', 'qué le respondo', 'me dijo', 'me pregunt'],
    // Seducción
    'seduccion': ['seducci', 'seducir', 'conquistar', 'ligar', 'coquete', 'ligue', 'atraer', 'atracci', 'besar', 'beso'],
    // Marco mental
    'marco_mental': ['marco mental', 'frame', 'mentalidad', 'mindset', 'actitud', 'confianza', 'autoestima', 'seguridad'],
    // Rechazo
    'rechazo': ['rechaz', 'me rechazó', 'no le gusto', 'no me pela', 'me ignora', 'ghoste', 'me dejó en visto'],
    // Ex / ruptura
    'ex': ['mi ex', 'ex novia', 'ruptura', 'terminamos', 'cortamos', 'superarla', 'olvidarla', 'volver con'],
    // Friendzone
    'friendzone': ['friendzone', 'zona de amigos', 'amigos nada más', 'solo amigos', 'me ve como amigo'],
    // Manipulación
    'manipulacion': ['manipul', 'psicolog', 'oscura', 'persuasi', 'control', 'gaslighting', 'narcisis', 'toxic'],
    // Celos
    'celos': ['celos', 'celoso', 'celosa', 'me da celos', 'tiene celos'],
    // Novio / novia / relación
    'relacion': ['novio', 'novia', 'relaci', 'pareja', 'matrimonio', 'casarse', 'comprometid'],
    // Sigma / alfa
    'sigma': ['sigma', 'alfa', 'alpha', 'beta', 'red pill', 'hombre de valor', 'alto valor'],
    // Lenguaje corporal
    'lenguaje_corporal': ['lenguaje corporal', 'postura', 'contacto visual', 'gestos', 'microexpresion'],
    // Dinero / estatus
    'estatus': ['estatus', 'status', 'dinero', 'éxito', 'exitoso', 'rico', 'plata', 'lana'],
    // Instagram / redes
    'digital': ['instagram', 'tinder', 'redes', 'perfil', 'match', 'app de citas', 'online'],
  }

  const matched = []
  for (const [category, words] of Object.entries(keywords)) {
    if (words.some(w => t.includes(w))) {
      matched.push(category)
    }
  }

  if (matched.length === 0) return ''

  const chunks = []
  let totalLen = 0
  for (const cat of matched) {
    for (const [key, entry] of Object.entries(TOPIC_INDEX)) {
      if (key.includes(cat) || cat.split('_').some(c => key.includes(c))) {
        if (totalLen + entry.text.length > maxChars) break
        chunks.push(\`[\${entry.book}] \${entry.text.slice(0, 500)}\`)
        totalLen += 500
      }
    }
    if (totalLen >= maxChars) break
  }
  return chunks.join('\\n\\n')
}

module.exports = {
  SHIT_TESTS_PDF,
  SOCIAL_SYSTEM_PROMPT,
  TOPIC_INDEX,
  findRelevantKnowledge,
}
`

const outPath = path.join(__dirname, 'src', 'data', 'libros-knowledge.js')
fs.writeFileSync(outPath, output)
console.log(`\n✅ Written to ${outPath}`)
console.log(`   ${allShitTests.length} shit tests total`)
console.log(`   ${Object.keys(topicIndex).length} topic entries`)
console.log(`   Social prompt: ${socialPrompt.length} chars`)
