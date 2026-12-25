import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { Button, ErrorMessage, linkClass, Loading } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { queryClient, useMe } from '../../lib/session.ts';
import { AuthLayout, useLinkToken } from '../auth/AuthPages.tsx';

export function InvitationPage() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const { data: me, isPending } = useMe();
  const accept = useMutation({
    mutationFn: () => api<{ projectId: string }>('POST', '/invitations/accept', { token }),
    onSuccess: async ({ projectId }) => {
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await navigate(`/proyectos/${projectId}`, { replace: true });
    },
  });
  if (isPending) return <Loading />;
  return (
    <AuthLayout title="Invitación a un proyecto" footer={<Link to="/" className={linkClass}>Ir a Zenv</Link>}>
      {me ? (
        <div className="grid gap-4">
          <p>Has entrado como {me.email}.</p>
          <ErrorMessage error={accept.error} />
          <Button variant="primary" busy={accept.isPending} onClick={() => accept.mutate()}>Aceptar invitación</Button>
        </div>
      ) : (
        <p>Entra o crea una cuenta con el correo que ha recibido la invitación, y vuelve a abrir el enlace.</p>
      )}
    </AuthLayout>
  );
}
