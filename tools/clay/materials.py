# Physical identity of every painted label: metalness is 0 or 1, roughness stays inside the range measured for that material.
KIND=dict(fur=(0,.86,.75,.95),hair=(0,.46,.35,.55),feather=(0,.72,.6,.85),skin=(0,.5,.4,.6),silk=(0,.42,.3,.5),linen=(0,.8,.7,.9),leather=(0,.58,.45,.7),scale=(0,.48,.35,.6),
 rock=(0,.86,.75,.95),bark=(0,.75,.6,.85),leaf=(0,.62,.5,.75),horn=(0,.52,.4,.65),straw=(0,.86,.75,.95),ice=(0,.28,.2,.4),jade=(0,.3,.22,.4),lacquer=(0,.44,.35,.55),metal=(1,.37,.25,.5),mirror=(1,.1,.06,.16))
LABEL=dict(ice='ice',jade='jade',horn='horn',antler='horn',claw='horn',beak='horn',ivory='horn',hoof='horn',straw='straw',rope='straw',leaf='leaf',belly='scale',mirror='mirror',steel='metal',gold='metal',silver='metal',iron='metal',bronze='metal',
 grip='leather',strap='leather',boot='leather',belt='leather',leather='leather',pouch='leather',gourd='leather',skin='skin',face='skin',band='rock',stele='rock',hair='hair',beard='hair',mane='fur',wing='feather')
OWN=dict(wb_shadow_sword_lord=dict(robe='linen',fur='fur'),oath_5=dict(cloth='linen'),wb_furnace_warden=dict(cloth='linen',skin='leather',face='leather',hair='fur'),wb_crimson_construct=dict(armor='lacquer',cloth='linen',banner='linen',face='leather',hair='fur'),myth_kiln=dict(hair='fur'),
 wb_celestial_arbiter=dict(steel='lacquer',plume='feather'),wb_rogue_swordmaster=dict(robe='linen',skirt='linen',pants='linen',wrap='linen'),phantom_guardian=dict(plate='metal',skin='scale'),valley_spirit=dict(face='fur'),myth_ape=dict(skin='leather'),
 wb_briar_matriarch=dict(gold='bark'),lava_golem=dict(face='rock'),wb_magma_drake_lord=dict(leg='scale'),myth_storm=dict(leg='scale'),wb_void_roc_lord=dict(claw='scale'),wb_tomb_corpse_king=dict(skin='skin'),pet_spirit_crane=dict(base='feather'))
def kind(n,label,texture):
    k=OWN.get(n,{}).get(label) or LABEL.get(label) or texture.get(label,('linen',1))[0]; return 'horn' if k=='ridge' else k
