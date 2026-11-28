-- HortiNexo · seed local. El catálogo (unidades y productos) se carga en la migración 0150.
-- demo_reset() recrea las organizaciones DEMO para los usuarios demo que existan en auth.users
-- (créalos antes con scripts/create-demo-users.mjs). Si faltan usuarios, omite esas organizaciones.
select public.demo_reset();
