"""Kroppsform: generisk vuxen man, ca 1,80 m. Blandning av grundformer så att ingen verklig person avbildas."""
Y, O = .72, .28
M = 'macrodetails/'
TARGETS = {
    M + 'caucasian-male-young': Y * .8, M + 'caucasian-male-old': O * .8,
    M + 'african-male-young': .1, M + 'asian-male-young': .1,
    M + 'universal-male-young-maxmuscle-averageweight': .3,
    M + 'universal-male-old-averagemuscle-averageweight': O,
    M + 'height/male-young-averagemuscle-averageweight-maxheight': .08,
    M + 'proportions/male-young-averagemuscle-averageweight-idealproportions': .55,
    'nose/nose-scale-depth-decr': .25, 'nose/nose-width2-incr': .2, 'chin/chin-width-incr': .3,
    'chin/chin-prominent-incr': .2, 'head/head-oval': .2, 'neck/neck-scale-horiz-incr': .15,
}
